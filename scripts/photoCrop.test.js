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
