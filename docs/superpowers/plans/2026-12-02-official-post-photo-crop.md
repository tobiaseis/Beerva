# Official Post Photo Crop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins crop official post photos to 4:5 and see the post exactly as the feed will show it. The feed shows official post photos in a fixed 4:5 frame.

**Architecture:** Pure crop maths for any frame shape (`src/lib/photoCrop.ts`), which the avatar maths now delegates to with a square frame. A new `PhotoCropModal` for any aspect ratio. Admin tools opens it for official post photos and renders the real `OfficialFeedPostCard` as a live preview.

**Tech Stack:** Expo React Native and react-native-web, `expo-image-manipulator` on Android and iOS, a canvas on web, Node tests with the TypeScript transpiler, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-official-post-photo-crop-design.md`

Ground rules:

- Branch `ccr-0031fbe7-33j07b`.
- End every commit with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa
  ```
- Type check: `npx tsc --noEmit -p .`

## Files

| File | Responsibility |
| --- | --- |
| `src/lib/photoCrop.ts` (new) | Crop layout and rect for any frame shape |
| `src/lib/avatarCrop.ts` | Same exports, delegating to `photoCrop.ts` |
| `scripts/avatarCrop.test.js` | `.ts` loader hook only, so it can follow the new import |
| `scripts/photoCrop.test.js` (new) | Crop maths and wiring |
| `src/components/PhotoCropModal.tsx` (new) | The cropper for any aspect ratio |
| `src/lib/officialFeedPosts.ts` | `OFFICIAL_POST_PHOTO_ASPECT`, `OFFICIAL_POST_PHOTO_WIDTH` |
| `src/components/OfficialFeedPostCard.tsx` | Photo in a 4:5 frame |
| `src/screens/AdminToolsScreen.tsx` | Cropper on choose and take, thumbnail, live preview |
| `scripts/qa/checkNavigation.js` | Admin crop and preview flow |
| `package.json` | `test:photo-crop` |

---

### Task 1: Crop maths for any shape

**Files:** create `scripts/photoCrop.test.js` and `src/lib/photoCrop.ts`; modify `src/lib/avatarCrop.ts`, `scripts/avatarCrop.test.js` and `package.json`.

- [ ] **Step 1: Failing test.** Create `scripts/photoCrop.test.js`:

```js
// Crop maths for any frame shape (official post photos use 4:5), plus the
// wiring that keeps the official post cropper, its preview and the feed's
// 4:5 frame together.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const {
  clampPhotoZoom,
  getPhotoCropLayout,
  getPhotoCropRect,
  MAX_PHOTO_CROP_ZOOM,
  MIN_PHOTO_CROP_ZOOM,
} = require(path.join(root, 'src/lib/photoCrop.ts'));
const { getAvatarCropRect } = require(path.join(root, 'src/lib/avatarCrop.ts'));

const PORTRAIT = { frameWidth: 240, frameHeight: 300 }; // 4:5
const rect = (source, extra = {}) => getPhotoCropRect({ ...source, ...PORTRAIT, zoom: 1, offsetX: 0, offsetY: 0, ...extra });
const LANDSCAPE = { sourceWidth: 1200, sourceHeight: 800 };
const TALL = { sourceWidth: 800, sourceHeight: 1600 };

// 1. A landscape photo in a 4:5 frame: full height, centred.
assert.deepEqual(rect(LANDSCAPE), { originX: 280, originY: 0, width: 640, height: 800 });
// 2. Dragging left reveals the right-hand side, and stops at the edge.
assert.deepEqual(rect(LANDSCAPE, { offsetX: -999 }), { originX: 560, originY: 0, width: 640, height: 800 });
// 3. Zooming in to 2x crops half the size, still centred.
assert.deepEqual(rect(LANDSCAPE, { zoom: 2 }), { originX: 440, originY: 200, width: 320, height: 400 });
// 4. A tall photo: full width, centred vertically.
assert.deepEqual(rect(TALL), { originX: 0, originY: 300, width: 800, height: 1000 });
// 5. Every crop keeps the frame's 4:5 shape.
for (const cropped of [rect(LANDSCAPE), rect(LANDSCAPE, { zoom: 2 }), rect(TALL), rect(TALL, { zoom: 3.3, offsetY: 40 })]) {
  assert.ok(Math.abs(cropped.width / cropped.height - 0.8) < 0.01, `4:5 kept: ${cropped.width}x${cropped.height}`);
}

// 6. The preview layout covers the frame and clamps the drag.
const layout = getPhotoCropLayout({ ...LANDSCAPE, ...PORTRAIT, zoom: 1, offsetX: 500, offsetY: 50 });
assert.deepEqual(
  [layout.imageWidth, layout.imageHeight, layout.offsetX, layout.offsetY, layout.imageLeft, layout.imageTop],
  [450, 300, 105, 0, 0, 0]
);

// 7. Zoom limits.
assert.equal(clampPhotoZoom(0.2), MIN_PHOTO_CROP_ZOOM);
assert.equal(clampPhotoZoom(9), MAX_PHOTO_CROP_ZOOM);

// 8. A square frame gives exactly what the avatar maths gives.
for (const zoom of [1, 2.5]) {
  assert.deepEqual(
    getAvatarCropRect({ ...LANDSCAPE, frameSize: 300, zoom, offsetX: -40, offsetY: 10 }),
    getPhotoCropRect({ ...LANDSCAPE, frameWidth: 300, frameHeight: 300, zoom, offsetX: -40, offsetY: 10 })
  );
}

// 9. Wiring: the feed's 4:5 frame, the cropper, and the preview in Admin tools.
const posts = read('src/lib/officialFeedPosts.ts');
assert.match(posts, /export const OFFICIAL_POST_PHOTO_ASPECT = 4 \/ 5;/);
assert.match(posts, /export const OFFICIAL_POST_PHOTO_WIDTH = 1080;/);
const card = read('src/components/OfficialFeedPostCard.tsx');
assert.match(card, /aspectRatio: OFFICIAL_POST_PHOTO_ASPECT/);
assert.doesNotMatch(card, /height: 210/);
const modal = read('src/components/PhotoCropModal.tsx');
assert.match(modal, /getPhotoCropRect/);
assert.match(modal, /canvas\.toBlob/);
assert.match(modal, /manipulateAsync[\s\S]*crop:[\s\S]*resize:/);
const admin = read('src/screens/AdminToolsScreen.tsx');
assert.match(admin, /<PhotoCropModal[\s\S]*?aspect=\{OFFICIAL_POST_PHOTO_ASPECT\}[\s\S]*?outputWidth=\{OFFICIAL_POST_PHOTO_WIDTH\}/);
assert.match(admin, /How it looks in the feed/);
assert.match(admin, /<OfficialFeedPostCard/);
assert.doesNotMatch(admin, /prepareOfficialPostImage/, 'photos go through the cropper, not a plain resize');
// Profile pictures keep their own cropper.
assert.match(read('src/components/AvatarCropModal.tsx'), /getAvatarCropRect/);

console.log('photo crop tests passed');
```

- [ ] **Step 2: Run it.** Run `node scripts/photoCrop.test.js`. Expected: FAIL with `Cannot find module '.../src/lib/photoCrop.ts'`.

- [ ] **Step 3: The maths.** Create `src/lib/photoCrop.ts`:

```ts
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
```

- [ ] **Step 4: The avatar maths delegates.** Replace the whole of `src/lib/avatarCrop.ts` with:

```ts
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
```

- [ ] **Step 5: Let the avatar test follow the import.** In `scripts/avatarCrop.test.js`, add this after `const ts = require('typescript');`:

```js

// avatarCrop.ts imports photoCrop.ts; let Node load TypeScript imports too.
require.extensions['.ts'] = (tsModule, tsFilename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(tsFilename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: tsFilename,
  });
  tsModule._compile(outputText, tsFilename);
};
```

- [ ] **Step 6: npm script.** In `package.json`, after `"test:mate-search": "node scripts/mateSearch.test.js",` add:

```json
    "test:photo-crop": "node scripts/photoCrop.test.js",
```

- [ ] **Step 7: Run.** Run `node scripts/avatarCrop.test.js && node scripts/profileAvatarCrop.test.js && node scripts/photoCrop.test.js 2>&1 | grep -m1 "AssertionError\|passed\|Cannot"`.

Expected:
- both avatar tests pass
- the photo test gets past sections 1–8 and fails at section 9, the wiring, which Tasks 2 and 3 add

- [ ] **Step 8: Commit.**

```bash
git add src/lib/photoCrop.ts src/lib/avatarCrop.ts scripts/photoCrop.test.js scripts/avatarCrop.test.js package.json
git commit -m "feat(photo-crop): crop maths for any frame shape

Avatars delegate to it with a square frame; their tests pass unchanged.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

### Task 2: The cropper and the 4:5 feed frame

**Files:** create `src/components/PhotoCropModal.tsx`; modify `src/lib/officialFeedPosts.ts` and `src/components/OfficialFeedPostCard.tsx`.

- [ ] **Step 1: The shape.** In `src/lib/officialFeedPosts.ts`, add this directly above `export type OfficialFeedPostRow = {`:

```ts
// Official post photos are 4:5 portrait: cropped to it in Admin tools and
// shown in a 4:5 frame in the feed, so every phone shows the same picture.
export const OFFICIAL_POST_PHOTO_ASPECT = 4 / 5;
export const OFFICIAL_POST_PHOTO_WIDTH = 1080;

```

- [ ] **Step 2: The feed frame.** In `src/components/OfficialFeedPostCard.tsx`:
  - replace `height: 210,` inside `announcementImage` with `aspectRatio: OFFICIAL_POST_PHOTO_ASPECT,`
  - add `OFFICIAL_POST_PHOTO_ASPECT` to its import from `../lib/officialFeedPosts`, or add `import { OFFICIAL_POST_PHOTO_ASPECT } from '../lib/officialFeedPosts';` if it has no such import

- [ ] **Step 3: The cropper.** Create `src/components/PhotoCropModal.tsx`:

```tsx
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
```

- [ ] **Step 4: Type check.** Run `npx tsc --noEmit -p .`. Expected: no output.

- [ ] **Step 5: Commit.**

```bash
git add src/components/PhotoCropModal.tsx src/lib/officialFeedPosts.ts src/components/OfficialFeedPostCard.tsx
git commit -m "feat(photo-crop): a cropper for any shape, and 4:5 official photos in the feed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

### Task 3: Admin tools: crop on choose and take, thumbnail, live preview

**Files:** modify `src/screens/AdminToolsScreen.tsx`.

- [ ] **Step 1: Imports.**
  - Replace `import { isOfficialWinnerPost, OfficialFeedPost } from '../lib/officialFeedPosts';` with:
    ```tsx
    import {
      isOfficialWinnerPost,
      mapOfficialFeedPostRow,
      OFFICIAL_POST_PHOTO_ASPECT,
      OFFICIAL_POST_PHOTO_WIDTH,
      OfficialFeedPost,
    } from '../lib/officialFeedPosts';
    import { OfficialFeedPostCard } from '../components/OfficialFeedPostCard';
    import { PhotoCropModal } from '../components/PhotoCropModal';
    ```
  - In the `../lib/imageUpload` import, remove `prepareWebImageFromPickerAsset,` and `UPLOAD_IMAGE_MAX_WIDTH,`. After this task nothing else uses them.

- [ ] **Step 2: State.** After `const [selectedOfficialPostImage, setSelectedOfficialPostImage] = useState<SelectedImage | null>(null);` add:

```tsx
  // A freshly chosen photo waiting in the cropper.
  const [officialPostCropAsset, setOfficialPostCropAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
```

- [ ] **Step 3: Choosing and taking open the cropper.** Replace the whole `prepareOfficialPostImage` function and the whole `setOfficialPostPhoto` function, from `  const prepareOfficialPostImage = async` to the end of `setOfficialPostPhoto`, with:

```tsx
  // A new photo goes through the cropper first; the crop is what gets uploaded.
  const setOfficialPostPhoto = (asset: ImagePicker.ImagePickerAsset) => {
    if (pendingOfficialPostImageUrl) {
      setFormError('Retry publishing before changing the photo.');
      return;
    }
    setFormError(null);
    setOfficialPostCropAsset(asset);
  };

  const confirmOfficialPostCrop = (image: SelectedImage) => {
    setSelectedOfficialPostImage(image);
    setOfficialPostImageChanged(true);
    setOfficialPostCropAsset(null);
  };
```

In `chooseOfficialPostPhoto` and `takeOfficialPostPhoto`, replace `await setOfficialPostPhoto(result.assets[0]);` with `setOfficialPostPhoto(result.assets[0]);`.

- [ ] **Step 4: The preview data.** Directly above `  const addAction = activeSegment === 'challenges'`, add:

```tsx
  // The draft as an official post, for "How it looks in the feed".
  const officialPostPreview = useMemo(() => mapOfficialFeedPostRow({
    id: 'preview',
    kind: 'announcement',
    title: officialPostDraft.title.trim() || 'Your title',
    body: officialPostDraft.body.trim() || 'Your text',
    image_url: selectedOfficialPostImage?.uri || null,
    linked_challenge_id: officialPostDraft.linkedChallengeId,
    published_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    metadata: {},
  }), [officialPostDraft.body, officialPostDraft.linkedChallengeId, officialPostDraft.title, selectedOfficialPostImage?.uri]);
```

(`useMemo` is already imported from `react` in this file.)

- [ ] **Step 5: Render the cropper and the preview.** Replace:

```tsx
                  ) : null}
                </>
              )}

              {formError ? <Text style={styles.formError}>{formError}</Text> : null}
```

with:

```tsx
                  ) : null}

                  <FormLabel>How it looks in the feed</FormLabel>
                  <View style={styles.officialPostPreview} accessibilityLabel="Preview of the post in the feed">
                    <OfficialFeedPostCard post={officialPostPreview} onOpenProfile={() => {}} />
                  </View>
                  <PhotoCropModal
                    visible={Boolean(officialPostCropAsset)}
                    asset={officialPostCropAsset}
                    aspect={OFFICIAL_POST_PHOTO_ASPECT}
                    outputWidth={OFFICIAL_POST_PHOTO_WIDTH}
                    title="Crop photo"
                    onCancel={() => setOfficialPostCropAsset(null)}
                    onConfirm={confirmOfficialPostCrop}
                  />
                </>
              )}

              {formError ? <Text style={styles.formError}>{formError}</Text> : null}
```

- [ ] **Step 6: Thumbnail and preview styles.** Replace:

```tsx
  officialPostPhotoPreview: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
    backgroundColor: colors.cardMuted,
  },
```

with:

```tsx
  officialPostPhotoPreview: {
    width: 120,
    aspectRatio: OFFICIAL_POST_PHOTO_ASPECT,
    borderRadius: radius.md,
    backgroundColor: colors.cardMuted,
  },
  officialPostPreview: {
    pointerEvents: 'none',
  },
```

- [ ] **Step 7: Tests and type check.** Run `npx tsc --noEmit -p . && node scripts/photoCrop.test.js && node scripts/adminTools.test.js && node scripts/officialBeervaPosts.test.js`. Expected: no tsc output, and all three pass.

- [ ] **Step 8: Commit.**

```bash
git add src/screens/AdminToolsScreen.tsx
git commit -m "feat(photo-crop): crop official post photos to 4:5, preview the post

Choose photo and Take photo open the 4:5 cropper; the form shows a small
thumbnail and the real feed card as a live preview.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01A8tAoVcVcRiWBqkMMSTcLa"
```

### Task 4: Browser check, verification, push

**Files:** modify `scripts/qa/checkNavigation.js`.

- [ ] **Step 1: The flow.**
  - After the existing `require` lines at the top, add:
    ```js
    const fs = require('node:fs');
    const os = require('node:os');
    const { PNG } = require('pngjs');
    ```
  - Then insert this directly above `    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');`:

```js
    // 37. Admin: an official post photo is cropped to 4:5 and previewed as the feed shows it.
    {
      // A 1200 x 800 landscape test photo, so the 4:5 crop has to cut it.
      const photo = new PNG({ width: 1200, height: 800 });
      for (let y = 0; y < photo.height; y += 1) {
        for (let x = 0; x < photo.width; x += 1) {
          const index = (photo.width * y + x) << 2;
          photo.data[index] = Math.round((x / photo.width) * 255);
          photo.data[index + 1] = 120;
          photo.data[index + 2] = Math.round((y / photo.height) * 255);
          photo.data[index + 3] = 255;
        }
      }
      const photoPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'beerva-qa-')), 'landscape.png');
      fs.writeFileSync(photoPath, PNG.sync.write(photo));

      const { context, page, errors } = await openContext(browser, { isAdmin: true });
      await page.goto(`${base}/admin?initialSegment=official-posts`);
      await page.getByRole('button', { name: 'Create official post' }).click({ timeout: 20000 });
      await page.getByPlaceholder('Official Beerva announcement').fill('Julefrokost night');
      const chooser = page.waitForEvent('filechooser');
      await page.getByText('Choose photo', { exact: true }).click();
      await (await chooser).setFiles(photoPath);
      await page.getByRole('heading', { name: 'Crop photo', exact: true }).waitFor({ timeout: 15000 });
      const frame = await page.getByLabel('Photo crop frame').boundingBox();
      assert.ok(frame && Math.abs(frame.width / frame.height - 0.8) < 0.02, `the crop frame is 4:5 (${frame && (frame.width / frame.height).toFixed(3)})`);
      await page.getByRole('button', { name: 'Zoom photo in' }).click();
      await page.getByRole('button', { name: 'Use photo' }).click();
      await page.getByRole('heading', { name: 'Crop photo', exact: true }).waitFor({ state: 'detached', timeout: 15000 });
      const preview = page.getByLabel('Preview of the post in the feed');
      await preview.getByText('Julefrokost night', { exact: true }).waitFor({ timeout: 10000 });
      assert.ok(await preview.locator('img').count() > 0, 'the preview shows the cropped photo');
      ok('admins crop an official post photo to 4:5 and see the post as the feed will show it');
      assert.deepEqual(errors, []);
      await context.close();
    }
```

- [ ] **Step 2: Build and run.** Run `npm run build:web && node scripts/qa/checkNavigation.js | tail -1 && node scripts/qa/auditScreens.js --strict | tail -1`. Expected: `navigation checks passed (42)` and `audit finished: 0 finding group(s)`.

- [ ] **Step 3: Everything else.** Run every `scripts/*.test.js` (expected: 87 test files, 0 failed) and `npx tsc --noEmit -p .` (expected: no output).

- [ ] **Step 4: Screenshots, commit, push.**
  - Capture the cropper and the form's preview at 390 x 844 and 2x scale, and send them to the user.
  - Commit `scripts/qa/checkNavigation.js` with the attribution lines and push the branch.
