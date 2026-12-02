// Crop maths for any frame shape: where the photo sits inside the frame for a
// zoom and a drag, and which part of the original to cut so the saved photo
// matches the preview exactly. Avatars use a square frame; official post
// photos use 4:5.

export const MIN_PHOTO_CROP_ZOOM = 1;
export const MAX_PHOTO_CROP_ZOOM = 4;

export type PhotoCropInput = {
  sourceWidth: number;
  sourceHeight: number;
  frameWidth: number;
  frameHeight: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
};

export type PhotoCropLayout = {
  sourceWidth: number;
  sourceHeight: number;
  frameWidth: number;
  frameHeight: number;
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

export type PhotoCropRect = {
  originX: number;
  originY: number;
  width: number;
  height: number;
};

const clamp = (value: number, min: number, max: number) => {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
};

const positiveNumber = (value: number, fallback: number) => (
  Number.isFinite(value) && value > 0 ? value : fallback
);

export const clampPhotoZoom = (zoom: number) => clamp(zoom, MIN_PHOTO_CROP_ZOOM, MAX_PHOTO_CROP_ZOOM);

export const getPhotoCropLayout = (input: PhotoCropInput): PhotoCropLayout => {
  const frameWidth = positiveNumber(input.frameWidth, 1);
  const frameHeight = positiveNumber(input.frameHeight, frameWidth);
  const sourceWidth = positiveNumber(input.sourceWidth, frameWidth);
  const sourceHeight = positiveNumber(input.sourceHeight, frameHeight);
  const zoom = clampPhotoZoom(input.zoom);
  // Cover the frame at zoom 1, then zoom in from there.
  const scale = Math.max(frameWidth / sourceWidth, frameHeight / sourceHeight) * zoom;
  const imageWidth = sourceWidth * scale;
  const imageHeight = sourceHeight * scale;
  const maxOffsetX = Math.max(0, (imageWidth - frameWidth) / 2);
  const maxOffsetY = Math.max(0, (imageHeight - frameHeight) / 2);
  const offsetX = clamp(input.offsetX, -maxOffsetX, maxOffsetX);
  const offsetY = clamp(input.offsetY, -maxOffsetY, maxOffsetY);

  return {
    sourceWidth,
    sourceHeight,
    frameWidth,
    frameHeight,
    zoom,
    scale,
    imageWidth,
    imageHeight,
    imageLeft: (frameWidth - imageWidth) / 2 + offsetX,
    imageTop: (frameHeight - imageHeight) / 2 + offsetY,
    offsetX,
    offsetY,
    maxOffsetX,
    maxOffsetY,
  };
};

export const getPhotoCropRect = (input: PhotoCropInput): PhotoCropRect => {
  const layout = getPhotoCropLayout(input);
  const width = Math.max(1, Math.round(Math.min(layout.frameWidth / layout.scale, layout.sourceWidth)));
  const height = Math.max(1, Math.round(Math.min(layout.frameHeight / layout.scale, layout.sourceHeight)));
  const rawOriginX = ((layout.imageWidth - layout.frameWidth) / 2 - layout.offsetX) / layout.scale;
  const rawOriginY = ((layout.imageHeight - layout.frameHeight) / 2 - layout.offsetY) / layout.scale;

  return {
    originX: Math.round(clamp(rawOriginX, 0, layout.sourceWidth - width)),
    originY: Math.round(clamp(rawOriginY, 0, layout.sourceHeight - height)),
    width,
    height,
  };
};
