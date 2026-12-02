// Avatar crop maths: the photo crop maths with a square frame. The exports
// and results are unchanged; scripts/avatarCrop.test.js guards them.
import {
  clampPhotoZoom,
  getPhotoCropLayout,
  getPhotoCropRect,
  MAX_PHOTO_CROP_ZOOM,
  MIN_PHOTO_CROP_ZOOM,
} from './photoCrop';

export const MIN_AVATAR_CROP_ZOOM = MIN_PHOTO_CROP_ZOOM;
export const MAX_AVATAR_CROP_ZOOM = MAX_PHOTO_CROP_ZOOM;

export type AvatarCropInput = {
  sourceWidth: number;
  sourceHeight: number;
  frameSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
};

export type AvatarCropLayout = {
  sourceWidth: number;
  sourceHeight: number;
  frameSize: number;
  zoom: number;
  scale: number;
  imageWidth: number;
  imageHeight: number;
  imageLeft: number;
  imageTop: number;
  offsetX: number;
  offsetY: number;
  maxOffsetX: number;
  maxOffsetY: number;
};

export type AvatarCropRect = {
  originX: number;
  originY: number;
  width: number;
  height: number;
};

const toPhotoInput = (input: AvatarCropInput) => ({
  sourceWidth: input.sourceWidth,
  sourceHeight: input.sourceHeight,
  frameWidth: input.frameSize,
  frameHeight: input.frameSize,
  zoom: input.zoom,
  offsetX: input.offsetX,
  offsetY: input.offsetY,
});

export const clampAvatarZoom = (zoom: number) => clampPhotoZoom(zoom);

export const getAvatarCropLayout = (input: AvatarCropInput): AvatarCropLayout => {
  const { frameWidth, frameHeight: _frameHeight, ...layout } = getPhotoCropLayout(toPhotoInput(input));
  return { ...layout, frameSize: frameWidth };
};

export const getAvatarCropRect = (input: AvatarCropInput): AvatarCropRect => getPhotoCropRect(toPhotoInput(input));
