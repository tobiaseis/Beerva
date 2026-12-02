import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Minus, Plus, RotateCcw, X } from 'lucide-react-native';

import { showAlert } from '../lib/dialogs';
import { imageFromPickerAsset, SelectedImage } from '../lib/imageUpload';
import {
  clampPhotoZoom,
  getPhotoCropLayout,
  getPhotoCropRect,
  MAX_PHOTO_CROP_ZOOM,
  MIN_PHOTO_CROP_ZOOM,
  PhotoCropRect,
} from '../lib/photoCrop';
import { colors } from '../theme/colors';
import { radius, spacing } from '../theme/layout';
import { usePwaParityInsets } from '../theme/usePwaParityInsets';
import { typography } from '../theme/typography';
import { AppButton } from './AppButton';

type PhotoCropModalProps = {
  visible: boolean;
  asset: ImagePickerAsset | null;
  // Width divided by height: 4 / 5 for official post photos.
  aspect: number;
  // Width of the saved photo in pixels; the height follows from the aspect.
  outputWidth: number;
  title?: string;
  onCancel: () => void;
  onConfirm: (image: SelectedImage) => void;
};

const ZOOM_STEP = 0.18;
const PAN_STEP = 18;
const OUTPUT_QUALITY = 0.82;
// Room for the header, the zoom and move controls, and the buttons.
const CONTROLS_HEIGHT = 440;

const cropOnWeb = async (
  asset: ImagePickerAsset,
  cropRect: PhotoCropRect,
  outputWidth: number,
  outputHeight: number
): Promise<SelectedImage> => {
  const source = imageFromPickerAsset(asset);
  let sourceBlob = source.blob || source.file;
  if (!sourceBlob) {
    const response = await fetch(source.uri);
    if (!response.ok) throw new Error('Could not read the selected image.');
    sourceBlob = await response.blob();
  }

  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const imageElement = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = document.createElement('img');
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = objectUrl;
    });

    // The picker's size and the decoded size can differ; scale between them.
    const scaleX = imageElement.naturalWidth / Math.max(1, asset.width || imageElement.naturalWidth);
    const scaleY = imageElement.naturalHeight / Math.max(1, asset.height || imageElement.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not crop the photo.');

    context.drawImage(
      imageElement,
      cropRect.originX * scaleX,
      cropRect.originY * scaleY,
      cropRect.width * scaleX,
      cropRect.height * scaleY,
      0,
      0,
      outputWidth,
      outputHeight
    );

    const croppedBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', OUTPUT_QUALITY);
    });
    if (!croppedBlob) throw new Error('Could not crop the photo.');

    return {
      uri: URL.createObjectURL(croppedBlob),
      blob: croppedBlob,
      mimeType: 'image/jpeg',
      fileName: `${source.fileName?.replace(/\.[^.]+$/, '') || 'photo'}.jpg`,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

const cropOnNative = async (
  asset: ImagePickerAsset,
  cropRect: PhotoCropRect,
  outputWidth: number,
  outputHeight: number
): Promise<SelectedImage> => {
  const ImageManipulator = await import('expo-image-manipulator');
  const result = await ImageManipulator.manipulateAsync(
    asset.uri,
    [
      { crop: { originX: cropRect.originX, originY: cropRect.originY, width: cropRect.width, height: cropRect.height } },
      { resize: { width: outputWidth, height: outputHeight } },
    ],
    { compress: OUTPUT_QUALITY, format: ImageManipulator.SaveFormat.JPEG }
  );
  return {
    uri: result.uri,
    mimeType: 'image/jpeg',
    fileName: `${asset.fileName?.replace(/\.[^.]+$/, '') || 'photo'}.jpg`,
  };
};

const ControlButton = ({ label, disabled = false, onPress, children }: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled }}
    activeOpacity={0.74}
    disabled={disabled}
    onPress={onPress}
    style={[styles.controlButton, disabled ? styles.controlButtonDisabled : null]}
  >
    {children}
  </TouchableOpacity>
);

// Crop a photo to a fixed shape: drag to position, zoom, nudge or reset.
// What sits inside the frame is exactly what gets saved.
export const PhotoCropModal = ({
  visible,
  asset,
  aspect,
  outputWidth,
  title = 'Crop photo',
  onCancel,
  onConfirm,
}: PhotoCropModalProps) => {
  const { screenTopBarPaddingTop } = usePwaParityInsets();
  const { width, height } = useWindowDimensions();
  const frameWidth = Math.max(160, Math.min(300, width - 48, Math.floor((height - CONTROLS_HEIGHT) * aspect)));
  const frameHeight = Math.round(frameWidth / aspect);
  const outputHeight = Math.round(outputWidth / aspect);
  const sourceWidth = Math.max(1, asset?.width || frameWidth);
  const sourceHeight = Math.max(1, asset?.height || frameHeight);
  const [zoom, setZoom] = useState(MIN_PHOTO_CROP_ZOOM);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [processing, setProcessing] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  const cropInput = (nextZoom: number, x: number, y: number) => ({
    sourceWidth,
    sourceHeight,
    frameWidth,
    frameHeight,
    zoom: nextZoom,
    offsetX: x,
    offsetY: y,
  });
  const layout = getPhotoCropLayout(cropInput(zoom, offset.x, offset.y));

  useEffect(() => {
    setZoom(MIN_PHOTO_CROP_ZOOM);
    setOffset({ x: 0, y: 0 });
  }, [asset?.uri]);

  const clampOffset = (next: { x: number; y: number }, nextZoom = zoom) => {
    const nextLayout = getPhotoCropLayout(cropInput(nextZoom, next.x, next.y));
    return { x: nextLayout.offsetX, y: nextLayout.offsetY };
  };

  const applyZoom = (nextZoom: number) => {
    const safeZoom = clampPhotoZoom(nextZoom);
    setZoom(safeZoom);
    setOffset((current) => clampOffset(current, safeZoom));
  };

  const nudge = (deltaX: number, deltaY: number) => {
    setOffset((current) => clampOffset({ x: current.x + deltaX, y: current.y + deltaY }));
  };

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 2 || Math.abs(gesture.dy) > 2,
    onPanResponderGrant: () => {
      dragStart.current = { x: layout.offsetX, y: layout.offsetY };
    },
    onPanResponderMove: (_, gesture) => {
      setOffset(clampOffset({ x: dragStart.current.x + gesture.dx, y: dragStart.current.y + gesture.dy }));
    },
  }), [frameWidth, frameHeight, layout.offsetX, layout.offsetY, sourceHeight, sourceWidth, zoom]);

  const confirmCrop = async () => {
    if (!asset || processing) return;
    setProcessing(true);
    try {
      const cropRect = getPhotoCropRect(cropInput(zoom, layout.offsetX, layout.offsetY));
      const image = Platform.OS === 'web'
        ? await cropOnWeb(asset, cropRect, outputWidth, outputHeight)
        : await cropOnNative(asset, cropRect, outputWidth, outputHeight);
      onConfirm(image);
    } catch (error) {
      console.error('Photo crop error:', error);
      showAlert('Could not crop photo', 'Try another photo or choose this one again.');
    } finally {
      setProcessing(false);
    }
  };

  const zoomProgress = `${((layout.zoom - MIN_PHOTO_CROP_ZOOM) / (MAX_PHOTO_CROP_ZOOM - MIN_PHOTO_CROP_ZOOM)) * 100}%`;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onCancel}>
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: screenTopBarPaddingTop }]}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Close photo crop"
            activeOpacity={0.72}
            onPress={onCancel}
            style={styles.closeButton}
          >
            <X color={colors.text} size={22} />
          </TouchableOpacity>
        </View>

        <View style={styles.content}>
          <View
            {...panResponder.panHandlers}
            accessibilityLabel="Photo crop frame"
            style={[styles.cropFrame, { width: frameWidth, height: frameHeight }]}
          >
            {asset ? (
              <Image
                source={{ uri: asset.uri }}
                resizeMode="stretch"
                style={[
                  styles.cropImage,
                  { width: layout.imageWidth, height: layout.imageHeight, left: layout.imageLeft, top: layout.imageTop },
                ]}
              />
            ) : (
              <ActivityIndicator color={colors.primary} />
            )}
            <View pointerEvents="none" style={[styles.cropBorder, { width: frameWidth, height: frameHeight }]} />
          </View>

          <View style={styles.controls}>
            <View style={styles.zoomControls}>
              <ControlButton label="Zoom photo out" disabled={layout.zoom <= MIN_PHOTO_CROP_ZOOM} onPress={() => applyZoom(layout.zoom - ZOOM_STEP)}>
                <Minus color={colors.text} size={20} />
              </ControlButton>
              <View style={styles.zoomTrack}>
                <View style={[styles.zoomFill, { width: zoomProgress as any }]} />
              </View>
              <ControlButton label="Zoom photo in" disabled={layout.zoom >= MAX_PHOTO_CROP_ZOOM} onPress={() => applyZoom(layout.zoom + ZOOM_STEP)}>
                <Plus color={colors.text} size={20} />
              </ControlButton>
            </View>
            <View style={styles.panRow}>
              <ControlButton label="Move photo left" onPress={() => nudge(-PAN_STEP, 0)}>
                <ArrowLeft color={colors.text} size={20} />
              </ControlButton>
              <ControlButton label="Move photo up" onPress={() => nudge(0, -PAN_STEP)}>
                <ArrowUp color={colors.text} size={20} />
              </ControlButton>
              <ControlButton label="Reset photo crop" onPress={() => { setZoom(MIN_PHOTO_CROP_ZOOM); setOffset({ x: 0, y: 0 }); }}>
                <RotateCcw color={colors.text} size={20} />
              </ControlButton>
              <ControlButton label="Move photo down" onPress={() => nudge(0, PAN_STEP)}>
                <ArrowDown color={colors.text} size={20} />
              </ControlButton>
              <ControlButton label="Move photo right" onPress={() => nudge(PAN_STEP, 0)}>
                <ArrowRight color={colors.text} size={20} />
              </ControlButton>
            </View>
          </View>

          <View style={styles.actions}>
            <AppButton label="Cancel" variant="secondary" onPress={onCancel} style={styles.actionButton} />
            <AppButton
              label="Use photo"
              icon={<Check color={colors.background} size={19} />}
              onPress={confirmCrop}
              loading={processing}
              disabled={!asset}
              style={styles.actionButton}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    minHeight: 68,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    ...typography.h2,
    fontSize: 22,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  cropFrame: {
    backgroundColor: colors.surface,
    overflow: 'hidden',
    position: 'relative',
    borderRadius: radius.md,
  },
  cropImage: {
    position: 'absolute',
  },
  cropBorder: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  controls: {
    width: '100%',
    maxWidth: 360,
    gap: spacing.md,
    alignItems: 'center',
  },
  zoomControls: {
    width: '100%',
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  zoomTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  zoomFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  panRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  controlButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  controlButtonDisabled: {
    opacity: 0.4,
  },
  actions: {
    width: '100%',
    maxWidth: 360,
    flexDirection: 'row',
    gap: spacing.md,
  },
  actionButton: {
    flex: 1,
  },
});
