import { Platform } from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';

import { getChugVideoContentType, getChugVideoExtension, getChugVideoSizeError } from './chugVideoFormat';
import { supabase } from './supabase';

export const CHUG_VIDEO_BUCKET = 'chug_videos';

export type SelectedChugVideo = {
  uri: string;
  blob?: Blob;
  file?: File;
  mimeType?: string;
  fileName?: string;
  // Known length for in-app recordings, whose files report Infinity.
  durationMs?: number;
};

const cleanPathSegment = (segment: string) => segment.replace(/[^a-zA-Z0-9_-]/g, '');

const getExtension = (video: SelectedChugVideo) => getChugVideoExtension(video.mimeType, video.uri);

const getContentType = (video: SelectedChugVideo) => getChugVideoContentType(video.mimeType, video.uri);

// Checked before analysis, so nobody waits for a minute of analysis and an
// upload only to have the bucket refuse the file.
const assertChugVideoSize = (bytes?: number | null) => {
  const sizeError = getChugVideoSizeError(bytes);
  if (sizeError) throw new Error(sizeError);
};

export const chugVideoFromPickerAsset = async (asset: ImagePickerAsset): Promise<SelectedChugVideo> => {
  if (Platform.OS === 'web') {
    let blob = asset.file;
    if (!blob) {
      const response = await fetch(asset.uri);
      if (!response.ok) throw new Error('Could not read the recorded chug video.');
      blob = await response.blob() as File;
    }
    assertChugVideoSize(blob.size);
    return {
      uri: asset.uri,
      blob,
      file: asset.file,
      mimeType: asset.mimeType || blob.type || 'video/mp4',
      fileName: asset.fileName || asset.file?.name,
    };
  }

  assertChugVideoSize(asset.fileSize);
  return {
    uri: asset.uri,
    mimeType: asset.mimeType || 'video/mp4',
    fileName: asset.fileName || 'chug.mp4',
  };
};

export const uploadChugProofVideo = async (video: SelectedChugVideo, userId: string) => {
  const extension = getExtension(video);
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${extension}`;
  const storagePath = `users/${cleanPathSegment(userId)}/chugs/${fileName}`;
  const contentType = getContentType(video);

  if (Platform.OS === 'web') {
    let body = video.blob || video.file;
    if (!body) {
      const response = await fetch(video.uri);
      if (!response.ok) throw new Error('Could not read the recorded chug video.');
      body = await response.blob();
    }
    const { error } = await supabase.storage
      .from(CHUG_VIDEO_BUCKET)
      .upload(storagePath, await body.arrayBuffer(), {
        contentType,
        upsert: false,
      });
    if (error) throw error;
    return storagePath;
  }

  const FileSystem = await import('expo-file-system/legacy');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('No active session');

  const response = await FileSystem.uploadAsync(
    `https://yzrfihijpusvjypypnip.supabase.co/storage/v1/object/${CHUG_VIDEO_BUCKET}/${storagePath}`,
    video.uri,
    {
      httpMethod: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: 'sb_publishable_s-eJ6PwDoAIjnVlAH_ul1w_E3sgmM9v',
        'Content-Type': contentType,
      },
    }
  );

  if (response.status < 200 || response.status >= 300) {
    throw new Error('Failed to upload chug proof video: ' + response.body);
  }

  return storagePath;
};

export const createChugProofSignedUrl = async (path?: string | null) => {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from(CHUG_VIDEO_BUCKET)
    .createSignedUrl(path, 60 * 15);
  if (error) throw error;
  return data.signedUrl;
};

// Rolls back a proof whose attempt then failed to save. The storage policy lets
// owners delete files in their own folder.
export const removeChugProofVideo = async (path: string) => {
  const { error } = await supabase.storage.from(CHUG_VIDEO_BUCKET).remove([path]);
  if (error) throw error;
};
