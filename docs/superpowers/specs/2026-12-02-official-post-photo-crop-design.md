# Official Post Photo Crop and Preview

## Context

Admins publish official Beerva posts from Admin tools, optionally with a photo. Two things go wrong today:

- The photo is uploaded as it is.
- The feed shows it at full card width and a fixed 210 px height. How much of it gets cut off therefore depends on the phone's width, and the admin cannot see that before publishing.

## Scope

- **In scope:** the official post form in Admin tools (admins only), and how official post photos are shown in the feed.
- **Out of scope:**
  - Normal posts: nights, pub crawls, photos on nights, and their cards.
  - Profile pictures. Their cropper (`AvatarCropModal`) keeps its behaviour and its code.

## Behaviour

- **The feed:**
  - Official post photos sit in a fixed 4:5 portrait frame: full card width, with the height following from the shape.
  - Every phone shows the same part of the photo.
  - Tapping still opens the full photo.
- **Choosing or taking a photo** in the official post form opens a cropper locked to 4:5:
  - drag to position
  - "Zoom photo in" and "Zoom photo out" buttons
  - arrow buttons to nudge
  - a reset button
  - "Use photo" saves the crop, "Cancel" drops it
- **The saved photo** is exactly the framed area, exported as a 1080 × 1350 JPEG and uploaded on publish, as today.
- **Preview:** at the bottom of the form, "How it looks in the feed" shows the real `OfficialFeedPostCard`, filled with the draft's title, text and cropped photo, and updates as you type. Next to Replace and Remove, the photo section shows a small 4:5 thumbnail.
- **Editing an existing post:** its photo appears in the preview as the feed will show it. "Replace" picks a new photo and opens the cropper. Photos that are already uploaded cannot be re-cropped.
- **Existing posts:** their photos show the centre of the image in the 4:5 frame.
- **Errors:** if cropping fails, a dialog that also works on web says "Could not crop photo", and the previous photo stays.

## Architecture

- `src/lib/photoCrop.ts` (new): pure crop maths for any frame shape.
  - `getPhotoCropLayout({ sourceWidth, sourceHeight, frameWidth, frameHeight, zoom, offsetX, offsetY })` says where the photo sits inside the frame.
  - `getPhotoCropRect(...)` says which part of the original to cut.
  - `clampPhotoZoom` keeps the zoom between 1 and 4.
- `src/lib/avatarCrop.ts` keeps its exports and results, but delegates to `photoCrop.ts` with a square frame. Its existing tests verify that nothing changed.
- `src/components/PhotoCropModal.tsx` (new): the cropper for any aspect ratio.
  - Props: `visible`, `asset`, `aspect`, `outputWidth`, `title`, `onCancel`, `onConfirm`.
  - It crops with a canvas on web and with `expo-image-manipulator` (crop, then resize) on Android and iOS.
  - The frame is sized so the frame and all controls fit on small phones.
- `src/lib/officialFeedPosts.ts` holds the shape: `OFFICIAL_POST_PHOTO_ASPECT = 4 / 5` and `OFFICIAL_POST_PHOTO_WIDTH = 1080`.
- `OfficialFeedPostCard` swaps the fixed 210 px height for `aspectRatio: OFFICIAL_POST_PHOTO_ASPECT`.
- `AdminToolsScreen`:
  - "Choose photo" and "Take photo" open `PhotoCropModal`. Its confirmed image becomes the selected photo.
  - The old resize-only preparation is removed.
  - The preview card is added at the bottom of the form.

## Testing

- **Unit, `scripts/photoCrop.test.js`:**
  - for a 4:5 frame: centred crops of landscape and tall photos, dragging clamped at the edge, zoom, and covering layout
  - every crop keeps the 4:5 shape
  - a square frame gives the avatar maths' results
- **Source checks:** the card uses the 4:5 aspect ratio, and Admin tools wires the cropper and the preview.
- **The existing avatar tests** pass unchanged. `avatarCrop.test.js` gains only a loader hook so it can follow the new import.
- **Browser, `scripts/qa/checkNavigation.js`:** as an admin:
  1. open Official posts, then "Create official post", and type a title
  2. choose a generated test photo
  3. the cropper's frame is 4:5
  4. press "Use photo"
  5. the "How it looks in the feed" preview shows the title and the photo
