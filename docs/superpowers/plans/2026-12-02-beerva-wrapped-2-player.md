# Beerva Wrapped 2026, Plan 2: Story Player Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full-screen Wrapped story player at `/wrapped`: 19 loud, animated cards built from `get_wrapped`, with tap, hold and pause controls, and an admin-only way in so it can be checked before launch.

**Architecture:** Each card is its own small component in `src/components/wrapped/cards/`. The cards share a few building blocks: a theme module (palette, ground per card, sizes), a context that carries the card width and reduced-motion flag, text components that take their colour from the card, entrance and count-up helpers, a bottle-cap sticker and a photo print. `WrappedPlayer` shows one card at a time with progress bars and labelled tap zones. `WrappedScreen` loads the year through Plan 1's weekly cache and sizes the largest 9:16 card that fits.

**Tech Stack:** React Native 0.81 with react-native-web, `Animated` (native driver off the web), react-native-svg, expo-image, lucide-react-native, Node assertion tests, Playwright QA against the web build.

**Spec:** `docs/superpowers/specs/2026-12-02-beerva-wrapped-design.md`

**Plan order:** Plan 2 of 3. It needs Plan 1 (`2026-12-02-beerva-wrapped-1-data.md`): `src/lib/wrapped.ts`, `src/lib/wrappedApi.ts`, `src/lib/hangoverLabels.ts` and the `test:wrapped` script. Plan 3 (`2026-12-02-beerva-wrapped-3-launch.md`) adds the share button, the public entry points and the launch push.

---

## Decisions Baked Into This Plan

| Decision | Default | Where to change |
| --- | --- | --- |
| Card grounds | One per card (`CARD_GROUNDS`). Cards that can end up side by side never share a ground; the test checks every pair. Biggest night is stout and streak is jäger for that reason. | `wrappedTheme.ts`, Task 1 |
| Sizes | Everything is a share of the card width (`u = width / 100`), with body text never under 14 px and small text never under 13 px | `getCardSizes`, Task 1 |
| Card size | Largest 9:16 card that fits the safe area, at most 520 px wide | `getWrappedCardSize`, Task 1 |
| Time per card | 7 s, linear progress bar | `CARD_MS`, Task 5 |
| Tap zones | Left third back, right two thirds on, hold (250 ms) to pause | `WrappedPlayer`, Task 5 |
| Reduced motion | Final state at once, no auto-advance, no pause button | `motion.tsx` (Task 2), `WrappedPlayer` (Task 5) |
| Before launch | Admins open it from a "Preview Beerva Wrapped" button in Admin Tools. Plan 3 adds the public ways in. | Task 5 |
| Share button | Not in this plan. The share card leaves 64 px at the bottom, and the player has a `renderCardActions` slot that Plan 3 fills. | `ShareCard.tsx` (Task 4), `WrappedPlayer` (Task 5) |

## File Structure

| File | Responsibility |
| --- | --- |
| `App.tsx` (modify) | Loads Big Shoulders Display 900 |
| `src/theme/typography.ts` (modify) | `fontFamily.displayBlack` |
| `src/components/wrapped/wrappedTheme.ts` (create) | Palette, ground per card, sizes, giant-number fit, card size, contrast maths |
| `src/components/wrapped/WrappedCardContext.tsx` (create) | Card width, sizes, current ink and reduced motion for everything inside a card |
| `src/components/wrapped/WrappedText.tsx` (create) | `Giant`, `GiantWord`, `Head`, `Lead`, `Body`, `Small` in the card's ink |
| `src/components/wrapped/motion.tsx` (create) | Overshoot curve, `useEntrance`, `Enter`, `useCountUp` |
| `src/components/wrapped/BottleCap.tsx` (create) | The crimped bottle-cap sticker |
| `src/components/wrapped/PhotoPrint.tsx` (create) | A photo as a tilted print |
| `src/components/wrapped/wrappedImages.ts` (create) | The eight bundled Gemini images and their screen-reader labels |
| `src/components/wrapped/CardShell.tsx` (create) | A card's ground, padding and ink; `PushDown` |
| `src/components/wrapped/cards/*.tsx` (create, 19 files) | One component per card |
| `src/components/wrapped/cards/index.ts` (create) | `CARD_COMPONENTS`, one entry per card kind |
| `src/components/wrapped/WrappedPlayer.tsx` (create) | Progress bars, tap zones, hold, pause, close, web keys |
| `src/screens/WrappedScreen.tsx` (create) | Loading, ineligible, closed and error states; sizes the card |
| `src/navigation/RootNavigator.tsx` (modify) | `Wrapped` route at `/wrapped` |
| `src/screens/AdminToolsScreen.tsx` (modify) | "Preview Beerva Wrapped" button |
| `scripts/wrappedPlayer.test.js` (create) | Node tests for the theme, building blocks, cards, player, screen and route |
| `scripts/featureReachability.test.js` (modify) | Knows the new screen and its admin way in |
| `scripts/qa/fixtures.js`, `scripts/qa/checkNavigation.js` (modify) | A Wrapped fixture and three browser flows |
| `package.json` (modify) | `test:wrapped-player` script |

All commands run from the repository root.

---

### Task 1: Display font and Wrapped theme

**Files:**
- Create: `scripts/wrappedPlayer.test.js`
- Create: `src/components/wrapped/wrappedTheme.ts`
- Modify: `App.tsx` (the `useFonts` call)
- Modify: `src/theme/typography.ts` (`fontFamily`)
- Modify: `package.json` (`scripts`)

- [ ] **Step 1: Write the failing test**

Create `scripts/wrappedPlayer.test.js`. Later tasks add their sections above its last line.

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => {
  const fullPath = path.join(root, relativePath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
};

// Loads a .tsx file with some imports swapped for stand-ins, so pure helpers
// that live next to a component can be tested without React Native.
const loadWithMocks = (relativePath, mocks) => {
  const filename = path.join(root, relativePath);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { esModuleInterop: true, jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = Module._nodeModulePaths(path.dirname(filename));
  compiled.require = (request) => (
    Object.prototype.hasOwnProperty.call(mocks, request) ? mocks[request] : Module.prototype.require.call(compiled, request)
  );
  compiled._compile(outputText, filename);
  return compiled.exports;
};

// The card kinds, read from the WrappedCardKind union in src/lib/wrapped.ts.
const cardKinds = () => {
  const union = read('src/lib/wrapped.ts').match(/export type WrappedCardKind =([^;]+);/);
  assert.ok(union, 'WrappedCardKind is declared');
  return [...union[1].matchAll(/'([A-Za-z]+)'/g)].map((match) => match[1]);
};

// ---------------------------------------------------------------- theme

{
  const theme = loadTypeScriptModule('src/components/wrapped/wrappedTheme.ts');
  const kinds = cardKinds();
  assert.equal(kinds.length, 19, '19 cards');
  assert.deepEqual(Object.keys(theme.CARD_GROUNDS).sort(), [...kinds].sort(), 'every card has a ground');

  for (const [kind, { ground, ink }] of Object.entries(theme.CARD_GROUNDS)) {
    const ratio = theme.contrastRatio(theme.wrappedColors[ground], theme.wrappedColors[ink]);
    assert.ok(ratio >= 4.5, `${kind}: ${ink} on ${ground} is ${ratio.toFixed(2)}:1, under 4.5:1`);
  }
  assert.ok(theme.contrastRatio('#FFFFFF', '#000000') > 20.9, 'contrast maths');
  assert.equal(theme.wrappedColors.kriek, '#B8362A', 'kriek is the darkened red');

  // Cards that can be left out. Wherever they drop, the cards that end up
  // side by side still have different grounds.
  const optional = new Set(['rank', 'topBeers', 'strongest', 'shots', 'streak', 'topPubs', 'crowns', 'hangovers', 'cheered']);
  kinds.forEach((kind, index) => {
    for (let next = index + 1; next < kinds.length; next += 1) {
      const neighbour = kinds[next];
      assert.notEqual(
        theme.CARD_GROUNDS[kind].ground,
        theme.CARD_GROUNDS[neighbour].ground,
        `${kind} and ${neighbour} can end up side by side and share a ground`
      );
      if (!optional.has(neighbour)) break;
    }
  });
  console.log('ok   theme: every card passes 4.5:1, and neighbours never share a ground');

  const small = theme.getCardSizes(300);
  assert.equal(small.pad, 21);
  assert.equal(small.inner, 258);
  assert.equal(small.body, 14, 'body text never drops below 14 px');
  assert.equal(small.small, 13, 'small text never drops below 13 px');
  const large = theme.getCardSizes(500);
  assert.equal(large.giant, 200);
  assert.equal(large.body, 21);
  for (const text of ['47', '112', '3,121', '17.5%', '20:45']) {
    const fontSize = theme.fitGiant(large, text);
    assert.ok(fontSize <= large.giant, `${text} is never bigger than giant`);
    assert.ok(text.length * 0.52 * fontSize <= large.inner + 0.001, `${text} fits on one line`);
  }
  assert.deepEqual(theme.getWrappedCardSize(390, 844), { width: 390, height: 693 }, 'a phone: as wide as the screen');
  assert.deepEqual(theme.getWrappedCardSize(1440, 860), { width: 483, height: 858 }, 'a laptop: as tall as the window');
  assert.deepEqual(theme.getWrappedCardSize(2000, 2000), { width: 520, height: 924 }, 'never wider than 520');
  console.log('ok   sizes: text floors, giant numbers fit, the card is the largest 9:16 that fits');

  assert.match(read('App.tsx'), /BigShouldersDisplay_900Black: require\('@expo-google-fonts\/big-shoulders-display\/BigShouldersDisplay_900Black\.ttf'\)/, 'App loads the 900 weight');
  assert.match(read('src/theme/typography.ts'), /displayBlack: 'BigShouldersDisplay_900Black'/, 'typography names it displayBlack');
  const pkg = JSON.parse(read('package.json') || '{}');
  assert.equal(pkg.scripts && pkg.scripts['test:wrapped-player'], 'node scripts/wrappedPlayer.test.js');
  console.log('ok   font: Big Shoulders Display 900 is loaded as displayBlack');
}

console.log('\nwrapped player tests passed');
```

- [ ] **Step 2: Add the npm script**

In `package.json`, add this line right after `"test:wrapped": "node scripts/wrapped.test.js",`:

```json
    "test:wrapped-player": "node scripts/wrappedPlayer.test.js",
```

- [ ] **Step 3: Run the test to see it fail**

Run: `npm run test:wrapped-player`
Expected: FAIL with `Error: ENOENT: no such file or directory, open '.../src/components/wrapped/wrappedTheme.ts'`

- [ ] **Step 4: Load the 900 weight**

In `App.tsx`, inside `useFonts({ ... })`, replace:

```tsx
    // so load the two display weights directly instead of the barrel import.
    BigShouldersDisplay_800ExtraBold: require('@expo-google-fonts/big-shoulders-display/BigShouldersDisplay_800ExtraBold.ttf'),
```

with:

```tsx
    // so load the display weights directly instead of the barrel import.
    BigShouldersDisplay_900Black: require('@expo-google-fonts/big-shoulders-display/BigShouldersDisplay_900Black.ttf'),
    BigShouldersDisplay_800ExtraBold: require('@expo-google-fonts/big-shoulders-display/BigShouldersDisplay_800ExtraBold.ttf'),
```

In `src/theme/typography.ts`, add after the `display: 'BigShouldersDisplay_800ExtraBold',` line in `fontFamily`:

```ts
  // The heaviest weight, for Wrapped's giant numbers and words.
  displayBlack: 'BigShouldersDisplay_900Black',
```

- [ ] **Step 5: Write the theme**

Create `src/components/wrapped/wrappedTheme.ts`:

```ts
import type { WrappedCardKind } from '../../lib/wrapped';

// Wrapped's own palette: one loud beer-world colour per card. Kept apart from
// the app theme on purpose; Wrapped is meant to look like an event.
export const wrappedColors = {
  stout: '#1E1712',
  ink: '#1B130B',
  foam: '#F4EADB',
  lager: '#F2A93B',
  hop: '#9DCB55',
  // Darkened from #C63D2E so foam body text passes 4.5:1.
  kriek: '#B8362A',
  jager: '#183F31',
  rose: '#F3A6B8',
} as const;

export type WrappedColor = keyof typeof wrappedColors;
export type WrappedInk = 'ink' | 'foam';

// Ground and text colour per card. Neighbouring cards never share a ground,
// even when cards in between are left out.
export const CARD_GROUNDS: Record<WrappedCardKind, { ground: WrappedColor; ink: WrappedInk }> = {
  intro: { ground: 'lager', ink: 'ink' },
  nights: { ground: 'hop', ink: 'ink' },
  pints: { ground: 'stout', ink: 'foam' },
  rank: { ground: 'rose', ink: 'ink' },
  topBeers: { ground: 'hop', ink: 'ink' },
  strongest: { ground: 'kriek', ink: 'foam' },
  split: { ground: 'foam', ink: 'ink' },
  shots: { ground: 'jager', ink: 'foam' },
  peakMonth: { ground: 'kriek', ink: 'foam' },
  firstBeer: { ground: 'jager', ink: 'foam' },
  biggestNight: { ground: 'stout', ink: 'foam' },
  streak: { ground: 'jager', ink: 'foam' },
  topPubs: { ground: 'hop', ink: 'ink' },
  crowns: { ground: 'kriek', ink: 'foam' },
  hangovers: { ground: 'rose', ink: 'ink' },
  cheered: { ground: 'foam', ink: 'ink' },
  personality: { ground: 'lager', ink: 'ink' },
  beerva: { ground: 'jager', ink: 'foam' },
  share: { ground: 'stout', ink: 'foam' },
};

// Every size on a card is a share of its width, like the mockup's container
// units, with floors so body text never drops below 13 px.
export const getCardSizes = (width: number) => {
  const u = width / 100;
  const pad = 7 * u;
  return {
    u,
    pad,
    inner: width - pad * 2,
    gap: 3 * u,
    giant: 40 * u,
    giantWord: 17 * u,
    head: Math.max(22, 10.5 * u),
    lead: Math.max(15, 5 * u),
    body: Math.max(14, 4.2 * u),
    small: Math.max(13, 3.6 * u),
  };
};

export type CardSizes = ReturnType<typeof getCardSizes>;

// The largest 9:16 card that fits the space, at most 520 wide.
export const getWrappedCardSize = (width: number, height: number) => {
  const cardWidth = Math.floor(Math.min(520, width, (height * 9) / 16));
  return { width: cardWidth, height: Math.floor((cardWidth * 16) / 9) };
};

// A giant number that still fits on one line: Big Shoulders digits are about
// half an em wide.
export const fitGiant = (sizes: CardSizes, text: string) => (
  Math.min(sizes.giant, sizes.inner / (Math.max(1, text.length) * 0.52))
);

const channel = (hex: string, index: number) => {
  const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) => 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);

// WCAG contrast ratio between two #RRGGBB colours.
export const contrastRatio = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
```

- [ ] **Step 6: Run the test to see it pass**

Run: `npm run test:wrapped-player`
Expected:

```
ok   theme: every card passes 4.5:1, and neighbours never share a ground
ok   sizes: text floors, giant numbers fit, the card is the largest 9:16 that fits
ok   font: Big Shoulders Display 900 is loaded as displayBlack

wrapped player tests passed
```

- [ ] **Step 7: Commit**

```bash
git add App.tsx src/theme/typography.ts src/components/wrapped/wrappedTheme.ts scripts/wrappedPlayer.test.js package.json
git commit -m "feat(wrapped): display black weight and the Wrapped theme"
```

---

### Task 2: Card building blocks

**Files:**
- Create: `src/components/wrapped/WrappedCardContext.tsx`
- Create: `src/components/wrapped/WrappedText.tsx`
- Create: `src/components/wrapped/motion.tsx`
- Create: `src/components/wrapped/BottleCap.tsx`
- Create: `src/components/wrapped/PhotoPrint.tsx`
- Create: `src/components/wrapped/wrappedImages.ts`
- Create: `src/components/wrapped/CardShell.tsx`
- Modify: `scripts/wrappedPlayer.test.js`

The eight images are already in `assets/wrapped/` (`intro.jpg`, `loyalist.jpg`, `explorer.jpg`, `pub-crawler.jpg`, `night-owl.jpg`, `weekend-warrior.jpg`, `party-starter.jpg`, `regular.jpg`).

- [ ] **Step 1: Write the failing test**

In `scripts/wrappedPlayer.test.js`, add this block above the last line (`console.log('\nwrapped player tests passed');`):

```js
// ---------------------------------------------------------------- building blocks

{
  const reactStub = { createElement: () => null };
  const cap = loadWithMocks('src/components/wrapped/BottleCap.tsx', {
    react: reactStub,
    'react-native': { StyleSheet: { create: (styles) => styles, absoluteFill: {} }, Text: 'Text', View: 'View' },
    'react-native-svg': { __esModule: true, default: 'Svg', Circle: 'Circle', Path: 'Path' },
    '../../theme/typography': { fontFamily: { displayBlack: 'BigShouldersDisplay_900Black' } },
  });
  const capPath = cap.buildCapPath();
  assert.match(capPath, /^M[\d. L]+Z$/, 'one closed path');
  const points = capPath.slice(1, -1).split('L').map((point) => point.split(' ').map(Number));
  assert.equal(points.length, 252);
  assert.ok(points.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 100), 'inside the 100 x 100 box');
  const radii = points.map(([x, y]) => Math.hypot(x - 50, y - 50));
  assert.ok(Math.min(...radii) > 43 && Math.max(...radii) < 49, 'crimped between radius 43.4 and 48.6');

  assert.equal(cap.getCapFontSize('Skål', 100), 19, 'short words get 19% of the cap');
  for (const label of ['Wrapped', 'Pub Legend', 'Thirsty', 'Top 13%', 'Cheers', '63.8']) {
    const fontSize = cap.getCapFontSize(label, 100);
    const longest = Math.max(...label.split(' ').map((word) => word.length));
    assert.ok(longest * 0.62 * fontSize <= 66.001, `${label}: the longest word fits inside the ring`);
  }
  assert.equal(cap.getCapFontSize('Unbelievably', 40), 11, 'never under 11 px');
  console.log('ok   bottle cap: a crimped outline in its box, labels sized to fit');

  const images = read('src/components/wrapped/wrappedImages.ts');
  const files = [...images.matchAll(/require\('([^']+)'\)/g)].map((match) => match[1]);
  assert.equal(files.length, 8, 'the intro and seven personality images');
  for (const file of files) {
    const full = path.resolve(root, 'src/components/wrapped', file);
    assert.ok(fs.existsSync(full), `${file} exists`);
    assert.ok(fs.statSync(full).size <= 200 * 1024, `${file} is 200 KB or less`);
  }
  for (const type of ['loyalist', 'explorer', 'pub_crawler', 'night_owl', 'weekend_warrior', 'party_starter', 'regular']) {
    assert.match(images, new RegExp(`\\n  ${type}: require\\(`), `${type} has an image`);
    assert.match(images, new RegExp(`\\n  ${type}: '[^']+',`), `${type} has a label for screen readers`);
  }
  console.log('ok   images: eight bundled JPEGs of 200 KB or less, each personality with a label');

  const motion = read('src/components/wrapped/motion.tsx');
  assert.match(motion, /export const USE_NATIVE_DRIVER = Platform\.OS !== 'web';/);
  assert.match(motion, /Easing\.bezier\(0\.34, 1\.56, 0\.64, 1\)/, 'the overshoot curve');
  assert.match(motion, /reduceMotion \? 1 : 0/, 'reduced motion starts at the end state');
  assert.match(motion, /reduceMotion \? value : 0/, 'reduced motion shows the final number');
  console.log('ok   motion: overshoot, native driver off the web, reduced motion shows end states');
}
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npm run test:wrapped-player`
Expected: the three theme lines, then FAIL with `Error: ENOENT: no such file or directory, open '.../src/components/wrapped/BottleCap.tsx'`

- [ ] **Step 3: Write the card context**

Create `src/components/wrapped/WrappedCardContext.tsx`:

```tsx
import React, { createContext, useContext, useMemo } from 'react';

import { CardSizes, getCardSizes, WrappedInk } from './wrappedTheme';

type WrappedCardContextValue = {
  width: number;
  sizes: CardSizes;
  ink: WrappedInk;
  reduceMotion: boolean;
};

const WrappedCardContext = createContext<WrappedCardContextValue>({
  width: 360,
  sizes: getCardSizes(360),
  ink: 'foam',
  reduceMotion: false,
});

// The card's width (all sizes follow it) and whether motion is reduced.
export const WrappedCardProvider = ({ width, reduceMotion, children }: {
  width: number;
  reduceMotion: boolean;
  children: React.ReactNode;
}) => {
  const value = useMemo(() => ({ width, sizes: getCardSizes(width), ink: 'foam' as WrappedInk, reduceMotion }), [reduceMotion, width]);
  return <WrappedCardContext.Provider value={value}>{children}</WrappedCardContext.Provider>;
};

// Text inside takes this ink: the card's own, or a patch of another ground
// (the lager fill on the pints card).
export const InkScope = ({ ink, children }: { ink: WrappedInk; children: React.ReactNode }) => {
  const parent = useContext(WrappedCardContext);
  const value = useMemo(() => ({ ...parent, ink }), [ink, parent]);
  return <WrappedCardContext.Provider value={value}>{children}</WrappedCardContext.Provider>;
};

export const useWrappedCard = () => useContext(WrappedCardContext);
```

- [ ] **Step 4: Write the text components**

Create `src/components/wrapped/WrappedText.tsx`:

```tsx
import React from 'react';
import { StyleProp, Text, TextProps, TextStyle } from 'react-native';

import { fontFamily } from '../../theme/typography';
import { useWrappedCard } from './WrappedCardContext';
import { CardSizes, wrappedColors } from './wrappedTheme';

type Variant = 'giant' | 'giantWord' | 'head' | 'lead' | 'body' | 'small';

// Display faces keep fontWeight '400': each weight is its own font file.
const variantStyle = (variant: Variant, sizes: CardSizes): TextStyle => {
  switch (variant) {
    case 'giant':
      return { fontFamily: fontFamily.displayBlack, fontWeight: '400', fontSize: sizes.giant, lineHeight: sizes.giant * 0.9, fontVariant: ['tabular-nums'] };
    case 'giantWord':
      return { fontFamily: fontFamily.displayBlack, fontWeight: '400', fontSize: sizes.giantWord, lineHeight: sizes.giantWord * 0.98 };
    case 'head':
      return { fontFamily: fontFamily.display, fontWeight: '400', fontSize: sizes.head, lineHeight: sizes.head * 1.04 };
    case 'lead':
      return { fontFamily: fontFamily.bodySemiBold, fontWeight: '600', fontSize: sizes.lead, lineHeight: sizes.lead * 1.3 };
    case 'small':
      return { fontFamily: fontFamily.bodyMedium, fontWeight: '500', fontSize: sizes.small, lineHeight: sizes.small * 1.4 };
    default:
      return { fontFamily: fontFamily.body, fontWeight: '400', fontSize: sizes.body, lineHeight: sizes.body * 1.45 };
  }
};

type WrappedTextProps = TextProps & { style?: StyleProp<TextStyle>; children: React.ReactNode };

const makeText = (variant: Variant) => {
  const WrappedText = ({ style, children, ...rest }: WrappedTextProps) => {
    const { sizes, ink } = useWrappedCard();
    return (
      <Text {...rest} style={[variantStyle(variant, sizes), { color: wrappedColors[ink] }, style]}>
        {children}
      </Text>
    );
  };
  WrappedText.displayName = `Wrapped.${variant}`;
  return WrappedText;
};

export const Giant = makeText('giant');
export const GiantWord = makeText('giantWord');
export const Head = makeText('head');
export const Lead = makeText('lead');
export const Body = makeText('body');
export const Small = makeText('small');
```

- [ ] **Step 5: Write the motion helpers**

Create `src/components/wrapped/motion.tsx`:

```tsx
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleProp, ViewStyle } from 'react-native';

import { useWrappedCard } from './WrappedCardContext';

// Wrapped's motion: a slight overshoot, transform and opacity only, on the
// native driver where there is one. Reduced motion shows the end state.
export const OVERSHOOT = Easing.bezier(0.34, 1.56, 0.64, 1);
export const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const ENTER_MS = 700;
const COUNT_MS = 1100;

// 0 to 1 once, after a delay. Starts at 1 under reduced motion.
export const useEntrance = (delay = 0, duration = ENTER_MS, easing = OVERSHOOT) => {
  const { reduceMotion } = useWrappedCard();
  const progress = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return undefined;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
  }, [delay, duration, easing, progress, reduceMotion]);

  return progress;
};

type EnterProps = {
  children: React.ReactNode;
  delay?: number;
  motion?: 'rise' | 'pop' | 'slide';
  style?: StyleProp<ViewStyle>;
};

// An element arriving: rising, popping in or sliding in, staggered by delay.
export const Enter = ({ children, delay = 0, motion = 'rise', style }: EnterProps) => {
  const progress = useEntrance(delay);
  const opacity = progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  const transform = motion === 'pop'
    ? [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }]
    : motion === 'slide'
      ? [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-28, 0] }) }]
      : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }];

  return <Animated.View style={[style, { opacity, transform }]}>{children}</Animated.View>;
};

// One count-up per card: 0 to value over 1.1 s, easing out. Under reduced
// motion the final value shows straight away.
export const useCountUp = (value: number, delay = 150) => {
  const { reduceMotion } = useWrappedCard();
  const [shown, setShown] = useState(reduceMotion ? value : 0);

  useEffect(() => {
    if (reduceMotion) {
      setShown(value);
      return undefined;
    }
    let frame = 0;
    let startedAt: number | null = null;
    const tick = (time: number) => {
      if (startedAt === null) startedAt = time;
      const t = Math.min(1, (time - startedAt) / COUNT_MS);
      setShown(t >= 1 ? value : value * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    setShown(0);
    const timeout = setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
    };
  }, [delay, reduceMotion, value]);

  return shown;
};
```

- [ ] **Step 6: Write the bottle cap**

Create `src/components/wrapped/BottleCap.tsx`:

```tsx
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { fontFamily } from '../../theme/typography';

// A crimped bottle-cap outline in a 100 x 100 box: 21 teeth around a circle.
export const buildCapPath = (teeth = 21, steps = 252) => {
  const points: string[] = [];
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    const radius = 46 + 2.6 * Math.cos(angle * teeth);
    points.push(`${(50 + radius * Math.sin(angle)).toFixed(1)} ${(50 - radius * Math.cos(angle)).toFixed(1)}`);
  }
  return `M${points.join('L')}Z`;
};

const CAP_PATH = buildCapPath();

type BottleCapProps = {
  label: string;
  // A unit under a number ("litres" under "63.8"), in smaller type.
  sub?: string;
  size: number;
  ground: string;
  ink: string;
  rotate?: number;
};

// The label's size: 19% of the cap, smaller when its longest word would not
// fit across the inner ring (allowing 0.62 em per letter, wider than Big
// Shoulders' widest).
export const getCapFontSize = (label: string, size: number) => {
  const longest = Math.max(1, ...label.split(/\s+/).map((word) => word.length));
  return Math.max(11, Math.min(size * 0.19, (size * 0.66) / (longest * 0.62)));
};

// A sticker badge: one or two words, or a number, on a tilted bottle cap.
export const BottleCap = ({ label, sub, size, ground, ink, rotate = 8 }: BottleCapProps) => {
  const fontSize = getCapFontSize(label, size);
  const subSize = Math.max(11, fontSize * 0.6);
  return (
    <View style={[styles.cap, { width: size, height: size, transform: [{ rotate: `${rotate}deg` }] }]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Path d={CAP_PATH} fill={ground} />
        <Circle cx={50} cy={50} r={39} fill="none" stroke={ink} strokeOpacity={0.35} strokeWidth={1.4} />
      </Svg>
      <Text
        style={[styles.label, { color: ink, fontSize, lineHeight: fontSize * 1.02, paddingHorizontal: size * 0.15 }]}
        numberOfLines={2}
      >
        {label}
      </Text>
      {sub ? (
        <Text style={[styles.label, { color: ink, fontSize: subSize, lineHeight: subSize * 1.1 }]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  cap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: fontFamily.displayBlack,
    fontWeight: '400',
    textAlign: 'center',
  },
});
```

- [ ] **Step 7: Write the photo print**

Create `src/components/wrapped/PhotoPrint.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { wrappedColors } from './wrappedTheme';

type PhotoPrintProps = {
  source: React.ComponentProps<typeof Image>['source'];
  width: number;
  label: string;
  rotate?: number;
  onLoad?: () => void;
};

// A photo as a print stuck on the card: foam frame, deeper bottom edge, a
// small tilt and a soft shadow. 4:3 inside.
export const PhotoPrint = ({ source, width, label, rotate = -3, onLoad }: PhotoPrintProps) => {
  const border = width * 0.035;
  const imageWidth = width - border * 2;
  return (
    <View
      style={[
        styles.print,
        { width, padding: border, paddingBottom: width * 0.11, transform: [{ rotate: `${rotate}deg` }] },
      ]}
    >
      <Image
        source={source}
        style={{ width: imageWidth, height: imageWidth * 0.75 }}
        contentFit="cover"
        cachePolicy="disk"
        transition={0}
        accessibilityLabel={label}
        onLoad={onLoad}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  print: {
    backgroundColor: wrappedColors.foam,
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
```

- [ ] **Step 8: Register the images**

Create `src/components/wrapped/wrappedImages.ts`:

```ts
import type { WrappedPersonalityType } from '../../lib/wrapped';

// The eight Gemini images, made once and bundled (1200 x 900 JPEG each).
export const WRAPPED_INTRO_IMAGE = require('../../../assets/wrapped/intro.jpg');

export const PERSONALITY_IMAGES: Record<WrappedPersonalityType, number> = {
  loyalist: require('../../../assets/wrapped/loyalist.jpg'),
  explorer: require('../../../assets/wrapped/explorer.jpg'),
  pub_crawler: require('../../../assets/wrapped/pub-crawler.jpg'),
  night_owl: require('../../../assets/wrapped/night-owl.jpg'),
  weekend_warrior: require('../../../assets/wrapped/weekend-warrior.jpg'),
  party_starter: require('../../../assets/wrapped/party-starter.jpg'),
  regular: require('../../../assets/wrapped/regular.jpg'),
};

// What each picture shows, for screen readers.
export const PERSONALITY_IMAGE_LABELS: Record<WrappedPersonalityType, string> = {
  loyalist: 'One green beer bottle alone on a long bar',
  explorer: 'A table crowded with different beers',
  pub_crawler: 'A wet cobblestone street outside a pub window',
  night_owl: 'A half-full pint beside a burned-down candle',
  weekend_warrior: 'Pints raised in a packed bar',
  party_starter: 'A row of Jägerbombs and sambucas',
  regular: 'A quiet bar stool and a waiting pint in daylight',
};
```

- [ ] **Step 9: Write the card shell**

Create `src/components/wrapped/CardShell.tsx`:

```tsx
import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import type { Wrapped, WrappedCardKind } from '../../lib/wrapped';
import { InkScope, useWrappedCard } from './WrappedCardContext';
import { CARD_GROUNDS, wrappedColors } from './wrappedTheme';

export type WrappedCardProps = { wrapped: Wrapped };

// One full card: its ground colour, padding and text colour. The extra top
// padding leaves room for the player's progress bars and buttons; the share
// poster has no controls and passes 0.
export const CardShell = ({ kind, children, style, topInset = 44 }: {
  kind: WrappedCardKind;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  topInset?: number;
}) => {
  const { sizes } = useWrappedCard();
  const { ground, ink } = CARD_GROUNDS[kind];
  return (
    <InkScope ink={ink}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: wrappedColors[ground],
            paddingHorizontal: sizes.pad,
            paddingTop: sizes.pad + topInset,
            paddingBottom: sizes.pad,
            gap: sizes.gap,
          },
          style,
        ]}
      >
        {children}
      </View>
    </InkScope>
  );
};

// Pushes what follows to the bottom of the card.
export const PushDown = ({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={[styles.pushDown, style]}>{children}</View>
);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    overflow: 'hidden',
  },
  pushDown: {
    marginTop: 'auto',
  },
});
```

- [ ] **Step 10: Run the tests and the type check**

Run: `npm run test:wrapped-player`
Expected: six `ok` lines (theme, sizes, font, bottle cap, images, motion), then `wrapped player tests passed`.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 11: Commit**

```bash
git add src/components/wrapped scripts/wrappedPlayer.test.js
git commit -m "feat(wrapped): card context, type, motion, bottle cap and photo print"
```

---

### Task 3: Cards 1 to 10

**Files:**
- Create: `src/components/wrapped/cards/IntroCard.tsx`, `NightsCard.tsx`, `PintsCard.tsx`, `RankCard.tsx`, `TopBeersCard.tsx`, `StrongestCard.tsx`, `SplitCard.tsx`, `ShotsCard.tsx`, `PeakMonthCard.tsx`, `FirstBeerCard.tsx`

Every card follows one pattern: a `CardShell` for its kind, a `Lead` line, one giant number or word with at most one count-up, and the detail pushed to the bottom with `PushDown`. Elements arrive with `Enter`, staggered by `delay`. Cards read only the mapped `Wrapped` object from Plan 1. Task 4's test checks that every card file draws its own kind and uses no raw hex colours.

- [ ] **Step 1: Intro**

Create `src/components/wrapped/cards/IntroCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead } from '../WrappedText';
import { WRAPPED_INTRO_IMAGE } from '../wrappedImages';
import { wrappedColors } from '../wrappedTheme';

// Card 1. Also shown on its own, with loading set, while the year loads.
export const IntroCard = ({ loading = false }: Partial<WrappedCardProps> & { loading?: boolean }) => {
  const { width } = useWrappedCard();
  return (
    <CardShell kind="intro">
      <Enter motion="pop" style={styles.art}>
        <PhotoPrint source={WRAPPED_INTRO_IMAGE} width={width * 0.7} rotate={-4} label="A fresh pint on a wooden bar" />
        <View style={[styles.cap, { right: width * 0.04, bottom: -width * 0.07 }]}>
          <BottleCap label="Wrapped" size={width * 0.27} ground={wrappedColors.kriek} ink={wrappedColors.foam} rotate={12} />
        </View>
      </Enter>
      <Enter delay={150}>
        <Giant style={{ fontSize: width * 0.4, lineHeight: width * 0.38, marginTop: width * 0.06 }}>2026</Giant>
      </Enter>
      <Enter delay={250}>
        <Head>Your year on Beerva</Head>
      </Enter>
      <PushDown>
        <Enter delay={400}>
          <Lead>{loading ? 'Pouring your year' : 'Tap to start'}</Lead>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  art: {
    alignSelf: 'flex-start',
  },
  cap: {
    position: 'absolute',
  },
});
```

- [ ] **Step 2: Nights out**

Create `src/components/wrapped/cards/NightsCard.tsx`:

```tsx
import React from 'react';

import { formatCount, getUpdateLine } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { fitGiant } from '../wrappedTheme';

// Card 2.
export const NightsCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const shown = useCountUp(wrapped.nightsOut);
  const final = formatCount(wrapped.nightsOut);
  return (
    <CardShell kind="nights">
      <Enter>
        <Lead>You went out</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} nights`}>{formatCount(shown)}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>{wrapped.nightsOut === 1 ? 'night in 2026' : 'nights in 2026'}</Head>
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <Body>{getUpdateLine(wrapped)}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};
```

- [ ] **Step 3: Total pints**

Create `src/components/wrapped/cards/PintsCard.tsx`:

```tsx
import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { formatPints, formatTenth, getKegLine, getLitres } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp, useEntrance } from '../motion';
import { InkScope, useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

// Card 3. The lower part of the card fills with lager and a foam head.
export const PintsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const shown = useCountUp(wrapped.pints);
  const fill = useEntrance(300, 1400);
  const final = formatPints(wrapped.pints);
  const litres = `${formatTenth(getLitres(wrapped.pints))} litres`;
  return (
    <CardShell kind="pints">
      <Enter>
        <Lead>You drank</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} pints`}>{formatPints(shown)}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>pints</Head>
      </Enter>
      <Animated.View style={[styles.liquid, { transform: [{ scaleY: fill }] }]}>
        <View style={[styles.foam, { top: -width * 0.03, height: width * 0.06 }]} />
      </Animated.View>
      <InkScope ink="ink">
        <View style={[styles.liquidCopy, { left: sizes.pad, right: sizes.pad, bottom: sizes.pad, gap: sizes.gap * 0.7 }]}>
          <View style={styles.capRow}>
            <Enter motion="pop" delay={1200}>
              <BottleCap label={formatTenth(getLitres(wrapped.pints))} sub="litres" size={width * 0.26} ground={wrappedColors.foam} ink={wrappedColors.ink} rotate={-10} />
            </Enter>
          </View>
          <Enter delay={1300}>
            <Head>{getKegLine(wrapped.pints)}</Head>
          </Enter>
          <Enter delay={1400}>
            <Body>Every drink counted as 568&nbsp;ml pints.</Body>
          </Enter>
        </View>
      </InkScope>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  liquid: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '44%',
    backgroundColor: wrappedColors.lager,
    transformOrigin: 'bottom',
  },
  foam: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: wrappedColors.foam,
  },
  liquidCopy: {
    position: 'absolute',
  },
  capRow: {
    alignItems: 'flex-end',
  },
});
```

- [ ] **Step 4: Rank**

Create `src/components/wrapped/cards/RankCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { getRankLine } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 4. Only in the deck for the top half of at least 10 people.
export const RankCard = ({ wrapped }: WrappedCardProps) => {
  const { width } = useWrappedCard();
  const percent = wrapped.rankPercent ?? 0;
  const shown = Math.round(useCountUp(percent));
  return (
    <CardShell kind="rank">
      <Enter>
        <Lead>You drank more pints than</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant accessibilityLabel={getRankLine(percent)}>{`${shown}%`}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>of Beerva</Head>
      </Enter>
      <View style={styles.capRow}>
        <Enter motion="pop" delay={900}>
          <BottleCap label={`Top ${Math.max(1, 100 - percent)}%`} size={width * 0.3} ground={wrappedColors.ink} ink={wrappedColors.rose} rotate={-8} />
        </Enter>
      </View>
      <PushDown>
        <Enter delay={1000}>
          <Body>Out of everyone who logged a night in 2026.</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  capRow: {
    alignItems: 'flex-end',
  },
});
```

- [ ] **Step 5: Top beers**

Create `src/components/wrapped/cards/TopBeersCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { plural } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Head, Lead } from '../WrappedText';

// Card 5. Beers by name, ranked by drinks logged.
export const TopBeersCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const [first, ...rest] = wrapped.topBeers;
  return (
    <CardShell kind="topBeers">
      <Enter>
        <Lead>{wrapped.topBeers.length === 1 ? 'Your top beer' : `Your top ${wrapped.topBeers.length} beers`}</Lead>
      </Enter>
      <Enter motion="slide" delay={150} style={[styles.first, { gap: sizes.gap }]}>
        <Giant style={{ fontSize: sizes.giant * 0.6, lineHeight: sizes.giant * 0.55 }}>1</Giant>
        <View style={styles.firstCopy}>
          <GiantWord style={{ fontSize: sizes.giantWord * 0.82 }}>{first.name}</GiantWord>
          <Body>{plural(first.drinks, 'drink')}</Body>
        </View>
      </Enter>
      <View style={{ gap: sizes.gap * 0.6 }}>
        {rest.map((beer, index) => (
          <Enter key={beer.name} motion="slide" delay={450 + index * 80} style={[styles.row, { gap: sizes.gap }]}>
            <Head style={[styles.rank, { width: sizes.head * 0.9 }]}>{index + 2}</Head>
            <Body style={styles.name} numberOfLines={1}>{beer.name}</Body>
            <Head>{beer.drinks}</Head>
          </Enter>
        ))}
      </View>
      <PushDown>
        <Enter delay={900}>
          <Head>{`2026 was your ${first.name} era.`}</Head>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  first: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  firstCopy: {
    flex: 1,
    minWidth: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  rank: {
    textAlign: 'left',
  },
  name: {
    flex: 1,
    minWidth: 0,
  },
});
```

- [ ] **Step 6: Strongest beer**

Create `src/components/wrapped/cards/StrongestCard.tsx`:

```tsx
import React from 'react';

import { formatTenth, formatWrappedDay } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Lead } from '../WrappedText';
import { fitGiant } from '../wrappedTheme';

// Card 6. The highest ABV among beers (not shots, RTDs, wine or cocktails).
export const StrongestCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const beer = wrapped.strongestBeer;
  const shown = useCountUp(beer?.abv ?? 0);
  if (!beer) return null;
  const final = `${formatTenth(beer.abv)}%`;
  return (
    <CardShell kind="strongest">
      <Enter>
        <Lead>Your strongest beer</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} ABV`}>{`${formatTenth(shown)}%`}</Giant>
      </Enter>
      <Enter delay={260}>
        <GiantWord>{beer.name}</GiantWord>
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <Body>{beer.pub ? `${formatWrappedDay(beer.day)} at ${beer.pub}.` : `${formatWrappedDay(beer.day)}.`}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};
```

- [ ] **Step 7: Beer, wine and drinks**

Create `src/components/wrapped/cards/SplitCard.tsx`:

```tsx
import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { formatCount, getSplitHeadline } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useEntrance } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

const SEGMENTS = [
  { key: 'beer', label: 'Beer', color: wrappedColors.lager },
  { key: 'drink', label: 'Drinks', color: wrappedColors.kriek },
  { key: 'wine', label: 'Wine', color: wrappedColors.rose },
] as const;

const Segment = ({ flex, color, delay }: { flex: number; color: string; delay: number }) => {
  const grow = useEntrance(delay);
  return <Animated.View style={[styles.segment, { flex, backgroundColor: color, transform: [{ scaleX: grow }] }]} />;
};

// Card 7. Beer, wine and drinks as one bar.
export const SplitCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const headline = getSplitHeadline(wrapped.split);
  return (
    <CardShell kind="split">
      <Enter motion="pop">
        <Giant>{`${headline.percent}%`}</Giant>
      </Enter>
      <Enter delay={150}>
        <Head>{headline.words}</Head>
      </Enter>
      <View
        style={[styles.bar, { height: sizes.u * 12, borderRadius: sizes.u * 2, marginTop: sizes.gap }]}
        accessibilityRole="image"
        accessibilityLabel={`Beer ${wrapped.split.beer}, drinks ${wrapped.split.drink}, wine ${wrapped.split.wine}`}
      >
        {SEGMENTS.filter((segment) => wrapped.split[segment.key] > 0).map((segment, index) => (
          <Segment key={segment.key} flex={wrapped.split[segment.key]} color={segment.color} delay={300 + index * 110} />
        ))}
      </View>
      <View style={{ gap: sizes.gap * 0.5 }}>
        {SEGMENTS.map((segment, index) => (
          <Enter key={segment.key} delay={500 + index * 80} style={[styles.legendRow, { gap: sizes.gap }]}>
            <View style={[styles.swatch, { width: sizes.u * 4, height: sizes.u * 4, backgroundColor: segment.color }]} />
            <Lead style={styles.legendLabel}>{segment.label}</Lead>
            <Head>{formatCount(wrapped.split[segment.key])}</Head>
          </Enter>
        ))}
      </View>
      <PushDown>
        <Enter delay={800}>
          <Lead>{`${formatCount(headline.total)} drinks logged in 2026.`}</Lead>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: 'rgba(27, 19, 11, 0.08)',
  },
  segment: {
    height: '100%',
    transformOrigin: 'left',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swatch: {
    borderRadius: 3,
  },
  legendLabel: {
    flex: 1,
  },
});
```

- [ ] **Step 8: Jägerbombs and sambucas**

Create `src/components/wrapped/cards/ShotsCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 8. Left out when both are zero.
export const ShotsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const shots = wrapped.shots;
  if (!shots) return null;
  const total = shots.jagerbombs + shots.sambucas;
  return (
    <CardShell kind="shots">
      <Enter>
        <Lead>Shots of the year</Lead>
      </Enter>
      <View style={[styles.pair, { gap: sizes.gap * 2 }]}>
        <Enter motion="pop" delay={120} style={styles.half}>
          <Giant style={{ fontSize: sizes.giant * 0.75 }}>{formatCount(shots.jagerbombs)}</Giant>
          <Lead>{shots.jagerbombs === 1 ? 'Jägerbomb' : 'Jägerbombs'}</Lead>
        </Enter>
        <Enter motion="pop" delay={260} style={styles.half}>
          <Giant style={{ fontSize: sizes.giant * 0.75, color: wrappedColors.lager }}>{formatCount(shots.sambucas)}</Giant>
          <Lead>{shots.sambucas === 1 ? 'Sambuca' : 'Sambucas'}</Lead>
        </Enter>
      </View>
      <View style={styles.capRow}>
        <Enter motion="pop" delay={700}>
          <BottleCap label="Skål" size={width * 0.26} ground={wrappedColors.lager} ink={wrappedColors.ink} rotate={10} />
        </Enter>
      </View>
      <PushDown>
        <Enter delay={800}>
          <Body>{`${formatCount(total)} in all. Some nights needed a push.`}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  pair: {
    flexDirection: 'row',
  },
  half: {
    flex: 1,
  },
  capRow: {
    alignItems: 'flex-end',
  },
});
```

- [ ] **Step 9: Peak month**

Create `src/components/wrapped/cards/PeakMonthCard.tsx`:

```tsx
import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { formatPints, getPeakMonth, MONTH_NAMES, plural, WrappedMonth } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useEntrance } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead, Small } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

const Bar = ({ month, max, peak, index, height }: { month: WrappedMonth; max: number; peak: boolean; index: number; height: number }) => {
  const grow = useEntrance(300 + index * 60);
  const share = max > 0 ? month.pints / max : 0;
  return (
    <View style={styles.column}>
      <View style={[styles.track, { height }]}>
        <Animated.View
          style={[
            styles.bar,
            {
              height: Math.max(2, share * height),
              backgroundColor: peak ? wrappedColors.lager : 'rgba(244, 234, 219, 0.45)',
              transform: [{ scaleY: grow }],
            },
          ]}
        />
      </View>
      <Small style={styles.initial}>{MONTH_NAMES[month.month - 1][0]}</Small>
    </View>
  );
};

// Card 9. Pints per month as 12 bars, the peak month big.
export const PeakMonthCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const peak = getPeakMonth(wrapped.months);
  const max = Math.max(...wrapped.months.map((month) => month.pints));
  const name = MONTH_NAMES[peak.month - 1];
  return (
    <CardShell kind="peakMonth">
      <Enter>
        <Lead>Your peak month</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: Math.min(sizes.giant, sizes.inner / (name.length * 0.5)), paddingBottom: sizes.u * 2 }}>{name}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>{`${formatPints(peak.pints)} pints over ${plural(peak.nights, 'night')}`}</Head>
      </Enter>
      <PushDown>
        <View
          style={[styles.chart, { gap: sizes.u * 1.2 }]}
          accessibilityRole="image"
          accessibilityLabel={`Pints per month: ${wrapped.months.map((month) => `${MONTH_NAMES[month.month - 1]} ${formatPints(month.pints)}`).join(', ')}`}
        >
          {wrapped.months.map((month, index) => (
            <Bar key={month.month} month={month} max={max} peak={month.month === peak.month} index={index} height={width * 0.42} />
          ))}
        </View>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  column: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  track: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    transformOrigin: 'bottom',
  },
  initial: {
    textAlign: 'center',
  },
});
```

- [ ] **Step 10: First-beer time**

Create `src/components/wrapped/cards/FirstBeerCard.tsx`. The arc covers the middle half of nights (25th to 75th percentile, each rounded to the hour) on a 12-hour face; the hands spin into place.

```tsx
import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { getFirstBeerLine, getFirstBeerTimes, roundToFive, roundToHour } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useEntrance } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

const ARC_RADIUS = 74;
const ARC_LENGTH = 2 * Math.PI * ARC_RADIUS;

// Minutes after 06:00 to an angle on a 12-hour face, 0 at twelve o'clock.
const hourAngle = (minutesAfterSix: number) => ((((minutesAfterSix + 360) / 60) % 12) * 30 + 360) % 360;
const minuteAngle = (minutesAfterSix: number) => ((minutesAfterSix % 60) + 60) % 60 * 6;

const Hand = ({ size, length, thickness, from, to, delay }: {
  size: number;
  length: number;
  thickness: number;
  from: number;
  to: number;
  delay: number;
}) => {
  const spin = useEntrance(delay, 1100);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: [`${from}deg`, `${to}deg`] });
  return (
    <Animated.View
      style={[
        styles.hand,
        {
          left: size / 2 - thickness / 2,
          top: size / 2 - length,
          width: thickness,
          height: length,
          borderRadius: thickness / 2,
          transform: [{ rotate }],
        },
      ]}
    />
  );
};

// Card 10. The usual first-drink time on a clock, with the middle half of
// nights as an arc.
export const FirstBeerCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const firstBeer = wrapped.firstBeer;
  if (!firstBeer) return null;
  const times = getFirstBeerTimes(firstBeer);
  const usual = roundToFive(firstBeer.medianMinutes);
  const arcStart = hourAngle(roundToHour(firstBeer.p25Minutes));
  const arcSweep = Math.min(360, Math.max(6, (roundToHour(firstBeer.p75Minutes) - roundToHour(firstBeer.p25Minutes)) / 2));
  const size = width * 0.56;
  const scale = size / 200;
  const hourTo = hourAngle(usual);
  const minuteTo = minuteAngle(usual);
  return (
    <CardShell kind="firstBeer">
      <Enter>
        <Lead>Your first beer usually lands at</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, times.usual) }}>{times.usual}</Giant>
      </Enter>
      <View style={[styles.clock, { width: size, height: size }]} accessibilityRole="image" accessibilityLabel={`Clock showing ${times.usual}, with ${times.from} to ${times.to} highlighted`}>
        <Svg width={size} height={size} viewBox="0 0 200 200">
          <Circle cx={100} cy={100} r={92} fill="none" stroke={wrappedColors.foam} strokeOpacity={0.35} strokeWidth={3} />
          <Circle
            cx={100}
            cy={100}
            r={ARC_RADIUS}
            fill="none"
            stroke={wrappedColors.lager}
            strokeWidth={22}
            strokeDasharray={`${(ARC_LENGTH * arcSweep) / 360} ${ARC_LENGTH}`}
            rotation={arcStart - 90}
            originX={100}
            originY={100}
          />
          {Array.from({ length: 12 }, (_, hour) => (
            <Line
              key={hour}
              x1={100}
              y1={10}
              x2={100}
              y2={hour % 3 === 0 ? 20 : 17}
              stroke={wrappedColors.foam}
              strokeWidth={3}
              strokeLinecap="round"
              rotation={hour * 30}
              originX={100}
              originY={100}
            />
          ))}
          <Circle cx={100} cy={100} r={7} fill={wrappedColors.lager} />
        </Svg>
        <Hand size={size} length={46 * scale} thickness={8 * scale} from={hourTo - 90} to={hourTo} delay={400} />
        <Hand size={size} length={70 * scale} thickness={4.5 * scale} from={minuteTo - 1080} to={minuteTo} delay={400} />
      </View>
      <PushDown>
        <Enter delay={1500}>
          <Body>{getFirstBeerLine(firstBeer)}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  clock: {
    alignSelf: 'center',
  },
  hand: {
    position: 'absolute',
    backgroundColor: wrappedColors.foam,
    transformOrigin: 'bottom',
  },
});
```

- [ ] **Step 11: Type check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 12: Commit**

```bash
git add src/components/wrapped/cards
git commit -m "feat(wrapped): cards 1 to 10"
```

---

### Task 4: Cards 11 to 19 and the card registry

**Files:**
- Create: `src/components/wrapped/cards/BiggestNightCard.tsx`, `StreakCard.tsx`, `TopPubsCard.tsx`, `CrownsCard.tsx`, `HangoversCard.tsx`, `CheeredCard.tsx`, `PersonalityCard.tsx`, `BeervaCard.tsx`, `ShareCard.tsx`
- Create: `src/components/wrapped/cards/index.ts`
- Modify: `scripts/wrappedPlayer.test.js`

- [ ] **Step 1: Write the failing test**

In `scripts/wrappedPlayer.test.js`, add this block above the last line:

```js
// ---------------------------------------------------------------- cards

{
  const registry = read('src/components/wrapped/cards/index.ts');
  for (const kind of cardKinds()) {
    const entry = registry.match(new RegExp(`\\n  ${kind}: ([A-Za-z]+),`));
    assert.ok(entry, `${kind} is in CARD_COMPONENTS`);
    const source = read(`src/components/wrapped/cards/${entry[1]}.tsx`);
    assert.ok(source, `${entry[1]}.tsx exists`);
    assert.match(source, new RegExp(`<CardShell kind="${kind}"`), `${entry[1]} draws the ${kind} card`);
  }
  const cardFiles = fs.readdirSync(path.join(root, 'src/components/wrapped/cards')).filter((file) => file.endsWith('.tsx'));
  assert.equal(cardFiles.length, 19, 'one file per card');
  for (const file of cardFiles) {
    const source = read(`src/components/wrapped/cards/${file}`);
    assert.doesNotMatch(source, /useNativeDriver: (true|false)/, `${file} uses USE_NATIVE_DRIVER`);
    assert.doesNotMatch(source, /#[0-9A-Fa-f]{6}/, `${file} takes its colours from wrappedColors`);
  }
  const share = read('src/components/wrapped/cards/ShareCard.tsx');
  assert.match(share, /export const ShareCardContent = /, 'the share content can be drawn again for the poster');
  assert.doesNotMatch(share, /photoUrl|PhotoUrl/, 'the share image has no people\u2019s photos');
  console.log('ok   cards: all 19 registered, one file each, colours and motion from the shared modules');
}
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npm run test:wrapped-player`
Expected: six `ok` lines, then FAIL with `AssertionError [ERR_ASSERTION]: intro is in CARD_COMPONENTS`

- [ ] **Step 3: Biggest night**

Create `src/components/wrapped/cards/BiggestNightCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatPints, formatPubRoute, formatTenth, formatWrappedDay } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, GiantWord, Head, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 11. The night with the most units, with that night's photo.
export const BiggestNightCard = ({ wrapped }: WrappedCardProps) => {
  const { width } = useWrappedCard();
  const night = wrapped.biggestNight;
  if (!night) return null;
  const units = `${formatTenth(night.units)} units`;
  return (
    <CardShell kind="biggestNight">
      <Enter>
        <Lead>Your biggest night</Lead>
      </Enter>
      <Enter delay={120}>
        <GiantWord>{formatWrappedDay(night.day)}</GiantWord>
      </Enter>
      {night.photoUrl ? (
        <Enter motion="pop" delay={250} style={styles.photo}>
          <PhotoPrint source={{ uri: night.photoUrl }} width={width * 0.62} rotate={3} label={`Your photo from ${formatWrappedDay(night.day)}`} />
          <View style={[styles.cap, { right: -width * 0.08, top: -width * 0.06 }]}>
            <BottleCap label={formatTenth(night.units)} sub="units" size={width * 0.26} ground={wrappedColors.kriek} ink={wrappedColors.foam} rotate={10} />
          </View>
        </Enter>
      ) : (
        <Enter motion="pop" delay={250} style={styles.capOnly}>
          <BottleCap label={formatTenth(night.units)} sub="units" size={width * 0.36} ground={wrappedColors.kriek} ink={wrappedColors.foam} rotate={-8} />
        </Enter>
      )}
      <PushDown style={{ gap: width * 0.02 }}>
        <Enter delay={500}>
          <Head>{`${formatTenth(night.units)} units. ${formatPints(night.pints)} pints.`}</Head>
        </Enter>
        {night.pubs.length > 0 ? (
          <Enter delay={600}>
            <Body>{formatPubRoute(night.pubs)}</Body>
          </Enter>
        ) : null}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  photo: {
    alignSelf: 'center',
  },
  cap: {
    position: 'absolute',
  },
  capOnly: {
    alignSelf: 'flex-start',
  },
});
```

- [ ] **Step 4: Longest streak**

Create `src/components/wrapped/cards/StreakCard.tsx`:

```tsx
import React from 'react';

import { formatWrappedRange } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { Body, Giant, Head, Lead } from '../WrappedText';

// Card 12. Left out when the best run is one week.
export const StreakCard = ({ wrapped }: WrappedCardProps) => {
  const weeks = wrapped.streak?.weeks ?? 0;
  const shown = Math.round(useCountUp(weeks));
  if (!wrapped.streak) return null;
  return (
    <CardShell kind="streak">
      <Enter>
        <Lead>Your longest streak</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant accessibilityLabel={`${weeks} weeks`}>{shown}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>weeks in a row with a night out</Head>
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <Body>{`From ${formatWrappedRange(wrapped.streak.start, wrapped.streak.end)}.`}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};
```

- [ ] **Step 5: Top pubs**

Create `src/components/wrapped/cards/TopPubsCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { plural } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, GiantWord, Head, Lead } from '../WrappedText';

// Card 13. Pubs by nights, with a photo taken at the #1 pub.
export const TopPubsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const [first, ...rest] = wrapped.topPubs;
  return (
    <CardShell kind="topPubs">
      <Enter>
        <Lead>{wrapped.topPubs.length === 1 ? 'Your top pub' : `Your top ${wrapped.topPubs.length} pubs`}</Lead>
      </Enter>
      <Enter motion="slide" delay={150}>
        <GiantWord>{first.name}</GiantWord>
        <Body>{plural(first.nights, 'night')}</Body>
      </Enter>
      {wrapped.topPubPhotoUrl ? (
        <Enter motion="pop" delay={300} style={styles.photo}>
          <PhotoPrint source={{ uri: wrapped.topPubPhotoUrl }} width={width * 0.5} rotate={-3} label={`Your photo at ${first.name}`} />
        </Enter>
      ) : null}
      <PushDown style={{ gap: sizes.gap * 0.6 }}>
        {rest.map((pub, index) => (
          <Enter key={pub.name} motion="slide" delay={450 + index * 80} style={[styles.row, { gap: sizes.gap }]}>
            <Head style={{ width: sizes.head * 0.9 }}>{index + 2}</Head>
            <Body style={styles.name} numberOfLines={1}>{pub.name}</Body>
            <Body>{plural(pub.nights, 'night')}</Body>
          </Enter>
        ))}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  photo: {
    alignSelf: 'flex-end',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  name: {
    flex: 1,
    minWidth: 0,
  },
});
```

- [ ] **Step 6: Pub crowns**

Create `src/components/wrapped/cards/CrownsCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Head, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

const LISTED = 6;

// Card 14. Pubs where the user holds the Pub Legend crown right now.
export const CrownsCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const crowns = wrapped.pubCrowns;
  const shown = Math.round(useCountUp(crowns.length));
  const cap = (
    <View style={styles.capRow}>
      <Enter motion="pop" delay={700}>
        <BottleCap label="Pub Legend" size={width * 0.3} ground={wrappedColors.lager} ink={wrappedColors.ink} rotate={9} />
      </Enter>
    </View>
  );

  if (crowns.length === 1) {
    return (
      <CardShell kind="crowns">
        <Enter>
          <Lead>You hold the Pub Legend crown at</Lead>
        </Enter>
        <Enter motion="slide" delay={150}>
          <GiantWord>{crowns[0]}</GiantWord>
        </Enter>
        {cap}
        <PushDown>
          <Enter delay={900}>
            <Body>Check Pub Legends to see who is coming for it.</Body>
          </Enter>
        </PushDown>
      </CardShell>
    );
  }

  const listed = crowns.slice(0, LISTED);
  const more = crowns.length - listed.length;
  return (
    <CardShell kind="crowns">
      <Enter>
        <Lead>You hold the Pub Legend crown at</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, formatCount(crowns.length)) }} accessibilityLabel={`${crowns.length} pubs`}>{shown}</Giant>
      </Enter>
      <Enter delay={220}>
        <Head>pubs</Head>
      </Enter>
      {cap}
      <PushDown style={{ gap: sizes.gap * 0.4 }}>
        {listed.map((pub, index) => (
          <Enter key={pub} motion="slide" delay={400 + index * 80}>
            <Body numberOfLines={1}>{pub}</Body>
          </Enter>
        ))}
        {more > 0 ? (
          <Enter delay={400 + listed.length * 80}>
            <Body>{`And ${formatCount(more)} more.`}</Body>
          </Enter>
        ) : null}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  capRow: {
    alignItems: 'flex-end',
  },
});
```

- [ ] **Step 7: Hangovers**

Create `src/components/wrapped/cards/HangoversCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatTenth, getHangoverLine, plural } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, GiantWord, Lead } from '../WrappedText';
import { wrappedColors } from '../wrappedTheme';

// Card 15. The average morning-after rating with Beerva's word for it, and
// the worst morning.
export const HangoversCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const hangovers = wrapped.hangovers;
  if (!hangovers) return null;
  const line = getHangoverLine(hangovers);
  return (
    <CardShell kind="hangovers">
      <Enter>
        <Lead>Your average hangover</Lead>
      </Enter>
      <View style={[styles.row, { gap: sizes.gap * 1.3 }]}>
        <Enter motion="pop" delay={120}>
          <Giant accessibilityLabel={`${formatTenth(hangovers.average)} out of 10, ${line.word}`}>{formatTenth(hangovers.average)}</Giant>
        </Enter>
        <Enter motion="pop" delay={500}>
          <BottleCap label={line.word} size={width * 0.3} ground={wrappedColors.ink} ink={wrappedColors.rose} rotate={-8} />
        </Enter>
      </View>
      <Enter delay={300}>
        <Body>{`From ${plural(hangovers.mornings, 'morning')} you rated.`}</Body>
      </Enter>
      <PushDown>
        <Enter delay={700}>
          <Lead>Worst morning</Lead>
          <GiantWord>{line.worstDay}</GiantWord>
          <Body>{line.worstLine}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
```

- [ ] **Step 8: Most-cheered post**

Create `src/components/wrapped/cards/CheeredCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet } from 'react-native';

import { formatCount, formatWrappedDay, plural } from '../../../lib/wrapped';
import { BottleCap } from '../BottleCap';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, Giant, Head, Lead } from '../WrappedText';
import { fitGiant, wrappedColors } from '../wrappedTheme';

// Card 16. The post with the most cheers, with its photo.
export const CheeredCard = ({ wrapped }: WrappedCardProps) => {
  const { width, sizes } = useWrappedCard();
  const post = wrapped.mostCheered;
  const shown = Math.round(useCountUp(post?.cheers ?? 0, 400));
  if (!post) return null;
  const where = `${formatWrappedDay(post.day)}${post.pub ? ` at ${post.pub}` : ''}.`;
  return (
    <CardShell kind="cheered">
      <Enter>
        <Lead>Your most-cheered post</Lead>
      </Enter>
      {post.photoUrl ? (
        <Enter motion="pop" delay={150} style={styles.photo}>
          <PhotoPrint source={{ uri: post.photoUrl }} width={width * 0.6} rotate={-4} label={`Your photo from ${formatWrappedDay(post.day)}`} />
        </Enter>
      ) : (
        <Enter motion="pop" delay={150} style={styles.capOnly}>
          <BottleCap label="Cheers" size={width * 0.34} ground={wrappedColors.lager} ink={wrappedColors.ink} rotate={-8} />
        </Enter>
      )}
      <PushDown>
        <Enter motion="pop" delay={300}>
          <Giant style={{ fontSize: fitGiant(sizes, formatCount(post.cheers)) * 0.8 }} accessibilityLabel={plural(post.cheers, 'cheer')}>
            {formatCount(shown)}
          </Giant>
        </Enter>
        <Enter delay={400}>
          <Head>{post.cheers === 1 ? 'cheer' : 'cheers'}</Head>
        </Enter>
        <Enter delay={600}>
          <Body>{post.comments > 0 ? `${where} ${plural(post.comments, 'comment')} too.` : where}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  photo: {
    alignSelf: 'center',
  },
  capOnly: {
    alignSelf: 'flex-start',
  },
});
```

- [ ] **Step 9: Drinker personality**

Create `src/components/wrapped/cards/PersonalityCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet } from 'react-native';

import { getPersonalityProof, PERSONALITY_NAMES } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { Body, GiantWord, Lead } from '../WrappedText';
import { PERSONALITY_IMAGE_LABELS, PERSONALITY_IMAGES } from '../wrappedImages';

// Card 17. The personality, its picture and one line of proof.
export const PersonalityCard = ({ wrapped }: WrappedCardProps) => {
  const { width } = useWrappedCard();
  const { type } = wrapped.personality;
  return (
    <CardShell kind="personality">
      <Enter>
        <Lead>Your drinker personality</Lead>
      </Enter>
      <Enter motion="pop" delay={150} style={styles.print}>
        <PhotoPrint source={PERSONALITY_IMAGES[type]} width={width * 0.74} rotate={3} label={PERSONALITY_IMAGE_LABELS[type]} />
      </Enter>
      <PushDown>
        <Enter delay={500}>
          <GiantWord accessibilityRole="header">{PERSONALITY_NAMES[type]}</GiantWord>
        </Enter>
        <Enter delay={650}>
          <Body>{getPersonalityProof(wrapped.personality)}</Body>
        </Enter>
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  print: {
    alignSelf: 'center',
  },
});
```

- [ ] **Step 10: All of Beerva**

Create `src/components/wrapped/cards/BeervaCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount, formatPints, plural } from '../../../lib/wrapped';
import { CardShell, PushDown, WrappedCardProps } from '../CardShell';
import { Enter, useCountUp } from '../motion';
import { useWrappedCard } from '../WrappedCardContext';
import { Giant, Head, Lead, Small } from '../WrappedText';
import { fitGiant } from '../wrappedTheme';

// Card 18. Everyone together: totals only, never another person's numbers.
export const BeervaCard = ({ wrapped }: WrappedCardProps) => {
  const { sizes } = useWrappedCard();
  const { beerva } = wrapped;
  const final = formatPints(beerva.pints);
  const shown = useCountUp(beerva.pints);
  const facts = [
    { label: 'Most-drunk beer', value: beerva.topBeer },
    { label: 'Busiest pub', value: beerva.topPub },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  return (
    <CardShell kind="beerva">
      <Enter>
        <Lead>All of Beerva drank</Lead>
      </Enter>
      <Enter motion="pop" delay={120}>
        <Giant style={{ fontSize: fitGiant(sizes, final) }} accessibilityLabel={`${final} pints`}>
          {shown >= beerva.pints ? final : formatCount(shown)}
        </Giant>
      </Enter>
      <Enter delay={220}>
        <Head>{`pints in 2026, between ${plural(beerva.people, 'person', 'people')}`}</Head>
      </Enter>
      <PushDown style={{ gap: sizes.gap }}>
        {facts.map((fact, index) => (
          <Enter key={fact.label} delay={600 + index * 120}>
            <View style={styles.fact}>
              <Small>{fact.label}</Small>
              <Head>{fact.value}</Head>
            </View>
          </Enter>
        ))}
      </PushDown>
    </CardShell>
  );
};

const styles = StyleSheet.create({
  fact: {
    gap: 2,
  },
});
```

- [ ] **Step 11: Share card**

Create `src/components/wrapped/cards/ShareCard.tsx`. `ShareCardContent` is drawn again by Plan 3's share poster, so it takes the `Wrapped` object and an image-load callback, and shows no one's photos.

```tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { formatCount, formatPints, getRankLine, PERSONALITY_NAMES, Wrapped } from '../../../lib/wrapped';
import { CardShell, WrappedCardProps } from '../CardShell';
import { Enter } from '../motion';
import { PhotoPrint } from '../PhotoPrint';
import { useWrappedCard } from '../WrappedCardContext';
import { GiantWord, Lead, Small } from '../WrappedText';
import { PERSONALITY_IMAGE_LABELS, PERSONALITY_IMAGES } from '../wrappedImages';
import { wrappedColors } from '../wrappedTheme';

// Room the player keeps free at the bottom for the share button.
export const SHARE_ACTION_SPACE = 64;

type ShareCardContentProps = {
  wrapped: Wrapped;
  // Called when the personality picture has loaded, so a capture never
  // catches an empty frame.
  onImageLoad?: () => void;
};

// What the share image shows: personality, pints, nights out, top beer, top
// pub and the rank line when the rank card is shown. No people's photos.
export const ShareCardContent = ({ wrapped, onImageLoad }: ShareCardContentProps) => {
  const { width, sizes } = useWrappedCard();
  const name = PERSONALITY_NAMES[wrapped.personality.type];
  const nameSize = Math.min(sizes.u * 15, sizes.inner / (name.length * 0.45));
  const showRank = wrapped.rankPercent !== null && wrapped.rankPercent >= 50;
  const wide: { label: string; value: string | undefined; color: string }[] = [
    { label: 'Top beer', value: wrapped.topBeers[0]?.name, color: wrappedColors.foam },
    { label: 'Top pub', value: wrapped.topPubs[0]?.name, color: wrappedColors.foam },
    { label: 'Rank', value: showRank ? getRankLine(wrapped.rankPercent as number) : undefined, color: wrappedColors.rose },
  ];
  const shownFacts = wide.filter((fact): fact is { label: string; value: string; color: string } => Boolean(fact.value));
  const numberSize = sizes.u * 15;
  const valueSize = sizes.u * 8;
  const line = { borderTopWidth: 2, borderTopColor: 'rgba(244, 234, 219, 0.3)', paddingTop: sizes.u * 1.8 };

  return (
    <View style={{ gap: sizes.gap }}>
      <View style={[styles.top, { gap: sizes.gap }]}>
        <Lead style={styles.flex}>My 2026 on Beerva</Lead>
        <PhotoPrint
          source={PERSONALITY_IMAGES[wrapped.personality.type]}
          width={width * 0.3}
          rotate={8}
          label={PERSONALITY_IMAGE_LABELS[wrapped.personality.type]}
          onLoad={onImageLoad}
        />
      </View>
      <GiantWord style={{ fontSize: nameSize, lineHeight: nameSize * 0.95, color: wrappedColors.lager }}>{name}</GiantWord>
      <View style={[styles.pair, { gap: sizes.u * 4 }]}>
        <View style={[styles.flex, line]}>
          <Small>Pints</Small>
          <GiantWord style={{ fontSize: numberSize, lineHeight: numberSize, color: wrappedColors.lager, fontVariant: ['tabular-nums'] }}>
            {formatPints(wrapped.pints)}
          </GiantWord>
        </View>
        <View style={[styles.flex, line]}>
          <Small>Nights out</Small>
          <GiantWord style={{ fontSize: numberSize, lineHeight: numberSize, color: wrappedColors.hop, fontVariant: ['tabular-nums'] }}>
            {formatCount(wrapped.nightsOut)}
          </GiantWord>
        </View>
      </View>
      {shownFacts.map((fact) => (
        <View key={fact.label} style={line}>
          <Small>{fact.label}</Small>
          <GiantWord style={{ fontSize: valueSize, lineHeight: valueSize * 1.05, color: fact.color }} numberOfLines={2}>
            {fact.value}
          </GiantWord>
        </View>
      ))}
    </View>
  );
};

// Card 19. The player overlays the share button in the space left at the bottom.
export const ShareCard = ({ wrapped }: WrappedCardProps) => (
  <CardShell kind="share" style={{ paddingBottom: SHARE_ACTION_SPACE }}>
    <Enter>
      <ShareCardContent wrapped={wrapped} />
    </Enter>
  </CardShell>
);

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  pair: {
    flexDirection: 'row',
  },
});
```

- [ ] **Step 12: Card registry**

Create `src/components/wrapped/cards/index.ts`:

```ts
import type { ComponentType } from 'react';

import type { WrappedCardKind } from '../../../lib/wrapped';
import type { WrappedCardProps } from '../CardShell';
import { BeervaCard } from './BeervaCard';
import { BiggestNightCard } from './BiggestNightCard';
import { CheeredCard } from './CheeredCard';
import { CrownsCard } from './CrownsCard';
import { FirstBeerCard } from './FirstBeerCard';
import { HangoversCard } from './HangoversCard';
import { IntroCard } from './IntroCard';
import { NightsCard } from './NightsCard';
import { PeakMonthCard } from './PeakMonthCard';
import { PersonalityCard } from './PersonalityCard';
import { PintsCard } from './PintsCard';
import { RankCard } from './RankCard';
import { ShareCard } from './ShareCard';
import { ShotsCard } from './ShotsCard';
import { SplitCard } from './SplitCard';
import { StreakCard } from './StreakCard';
import { StrongestCard } from './StrongestCard';
import { TopBeersCard } from './TopBeersCard';
import { TopPubsCard } from './TopPubsCard';

// One component per card kind. A missing kind is a type error.
export const CARD_COMPONENTS: Record<WrappedCardKind, ComponentType<WrappedCardProps>> = {
  intro: IntroCard,
  nights: NightsCard,
  pints: PintsCard,
  rank: RankCard,
  topBeers: TopBeersCard,
  strongest: StrongestCard,
  split: SplitCard,
  shots: ShotsCard,
  peakMonth: PeakMonthCard,
  firstBeer: FirstBeerCard,
  biggestNight: BiggestNightCard,
  streak: StreakCard,
  topPubs: TopPubsCard,
  crowns: CrownsCard,
  hangovers: HangoversCard,
  cheered: CheeredCard,
  personality: PersonalityCard,
  beerva: BeervaCard,
  share: ShareCard,
};

export { IntroCard } from './IntroCard';
export { SHARE_ACTION_SPACE, ShareCardContent } from './ShareCard';
```

- [ ] **Step 13: Run the test and the type check**

Run: `npm run test:wrapped-player`
Expected: seven `ok` lines, the last `ok   cards: all 19 registered, one file each, colours and motion from the shared modules`, then `wrapped player tests passed`.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 14: Commit**

```bash
git add src/components/wrapped/cards scripts/wrappedPlayer.test.js
git commit -m "feat(wrapped): cards 11 to 19 and the card registry"
```

---

### Task 5: Player, screen, route and admin preview

**Files:**
- Create: `src/components/wrapped/WrappedPlayer.tsx`
- Create: `src/screens/WrappedScreen.tsx`
- Modify: `src/navigation/RootNavigator.tsx` (imports, `RootStackParamList`, `linking.config.screens`, `Stack.Navigator`)
- Modify: `src/screens/AdminToolsScreen.tsx` (lucide import, top bar, styles)
- Modify: `scripts/featureReachability.test.js`
- Modify: `scripts/wrappedPlayer.test.js`

- [ ] **Step 1: Write the failing test**

In `scripts/wrappedPlayer.test.js`, add this block above the last line:

```js
// ---------------------------------------------------------------- player, screen and route

{
  const player = read('src/components/wrapped/WrappedPlayer.tsx');
  assert.match(player, /export const CARD_MS = 7000;/, 'seven seconds a card');
  for (const label of ['Previous card', 'Next card']) {
    assert.ok(player.includes(`accessibilityLabel="${label}"`), `${label} is labelled`);
  }
  assert.ok(player.includes('<PlayerButton label="Close Wrapped"'), 'Close Wrapped is labelled');
  assert.match(player, /label=\{paused \? 'Play' : 'Pause'\}/, 'the pause button says what it does');
  assert.match(player, /onLongPress=\{\(\) => setHeld\(true\)\}/, 'hold to pause');
  assert.match(player, /const autoAdvance = Boolean\(wrapped\) && !reduceMotion;/, 'no auto-advance while loading or under reduced motion');
  assert.match(player, /styles\.backZone[\s\S]*flex: 1,[\s\S]*nextZone: \{\s*flex: 2,/, 'left third back, right two thirds on');
  assert.match(player, /event\.key === 'Escape'\) onClose\(\)/, 'Escape closes on the web');
  assert.match(player, /renderCardActions\?: \(kind: WrappedCardKind\) => React\.ReactNode;/, 'room for the share button');

  const screen = read('src/screens/WrappedScreen.tsx');
  assert.match(screen, /loadWrapped\(userId\)/, 'the screen loads through the weekly cache');
  for (const text of [
    'Not enough nights for a Wrapped yet.',
    'Three nights out in 2026 unlocks it. It updates every Monday.',
    "Check your connection and try again.",
    "label: 'Try again'",
  ]) {
    assert.ok(screen.includes(text), `the screen says "${text}"`);
  }
  assert.match(screen, /navigation\.canGoBack\(\)\) navigation\.goBack\(\);\s*else navigation\.navigate\('MainTabs'\);/, 'closing never strands you');

  const navigator = read('src/navigation/RootNavigator.tsx');
  assert.match(navigator, /import \{ WrappedScreen \} from '\.\.\/screens\/WrappedScreen';/);
  assert.match(navigator, /Wrapped: \{ notificationId\?: string \| null \} \| undefined;/);
  assert.match(navigator, /Wrapped: 'wrapped',/, '/wrapped opens it on the web');
  assert.match(navigator, /<Stack\.Screen name="Wrapped" component=\{WrappedScreen\}/);
  console.log('ok   player: 7 s cards, labelled tap zones, hold and pause, Escape; screen states; /wrapped route');
}
```

In `scripts/featureReachability.test.js`, add `'Wrapped'` to the end of `expectedStack`:

```js
const expectedStack = ['MainTabs', 'UserProfile', 'PubLegendDetail', 'ChallengeDetail', 'Notifications', 'PostDetail', 'EditSession', 'HangoverRating', 'ChugVerification', 'FakeBeer', 'AdminTools', 'Settings', 'WeeklyRecap', 'MateChallenge', 'NewMateChallenge', 'Wrapped'];
```

and add this entry to `features`, right after the `'Me: your week (recap)'` entry:

```js
  ['Admin: preview Wrapped before launch', 'src/screens/AdminToolsScreen.tsx', /navigation\.navigate\('Wrapped'\)/],
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npm run test:wrapped-player`
Expected: seven `ok` lines, then FAIL with `AssertionError [ERR_ASSERTION]: seven seconds a card`

Run: `npm run test:feature-reachability`
Expected: FAIL with `AssertionError [ERR_ASSERTION]: no stack screen was added or dropped without updating this guard`

- [ ] **Step 3: Write the player**

Create `src/components/wrapped/WrappedPlayer.tsx`. Only the current card is mounted (keyed by kind), so its entrance and count-up run each time it appears. The bar is timed in JS (`elapsed`), so pausing on the native driver keeps the time already spent.

```tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Pause, Play, X } from 'lucide-react-native';

import { getWrappedCards, Wrapped, WrappedCardKind } from '../../lib/wrapped';
import { CARD_COMPONENTS, IntroCard } from './cards';
import { USE_NATIVE_DRIVER } from './motion';
import { WrappedCardProvider } from './WrappedCardContext';
import { CARD_GROUNDS, getCardSizes, wrappedColors } from './wrappedTheme';

// Each card stays 7 seconds unless the person taps on.
export const CARD_MS = 7000;
const HOLD_MS = 250;

// A round button for the player's top row, in the current card's text colour.
export const PlayerButton = ({ label, color, onPress, children }: {
  label: string;
  color: string;
  onPress: () => void;
  children: React.ReactNode;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    hitSlop={4}
    style={({ pressed }) => [styles.button, { borderColor: color, opacity: pressed ? 0.6 : 1 }]}
  >
    {children}
  </Pressable>
);

const ProgressBar = ({ state, progress, color }: {
  state: 'done' | 'current' | 'todo';
  progress: Animated.Value;
  color: string;
}) => (
  <View style={styles.track}>
    <View style={[styles.rail, { backgroundColor: color }]} />
    {state === 'todo' ? null : (
      <Animated.View
        style={[
          styles.fill,
          { backgroundColor: color, transform: [{ scaleX: state === 'done' ? 1 : progress }] },
        ]}
      />
    )}
  </View>
);

type WrappedPlayerProps = {
  // Null while the year loads: the intro card waits with "Pouring your year".
  wrapped: Wrapped | null;
  width: number;
  height: number;
  reduceMotion: boolean;
  onClose: () => void;
  // Extra buttons laid over the bottom of a card (Plan 3's share button).
  renderCardActions?: (kind: WrappedCardKind) => React.ReactNode;
};

// The story player: progress bars, tap left to go back and right to go on,
// hold to pause, a pause button and a close button. Under reduced motion the
// cards wait for a tap.
export const WrappedPlayer = ({ wrapped, width, height, reduceMotion, onClose, renderCardActions }: WrappedPlayerProps) => {
  const cards = useMemo<WrappedCardKind[]>(() => (wrapped ? getWrappedCards(wrapped) : ['intro']), [wrapped]);
  const [index, setIndex] = useState(0);
  const [restart, setRestart] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const elapsed = useRef(0);

  const current = Math.min(index, cards.length - 1);
  const kind = cards[current];
  const isLast = current === cards.length - 1;
  const autoAdvance = Boolean(wrapped) && !reduceMotion;
  const running = autoAdvance && !paused && !held;
  const ink = wrappedColors[CARD_GROUNDS[kind].ink];
  const sizes = getCardSizes(width);

  const goNext = useCallback(() => {
    setIndex((value) => Math.min(value + 1, cards.length - 1));
  }, [cards.length]);

  const goBack = useCallback(() => {
    if (current === 0) setRestart((value) => value + 1);
    else setIndex(current - 1);
  }, [current]);

  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;

  // A new card (or the first card again) starts with an empty bar. Without
  // auto-advance the current bar is shown full.
  useEffect(() => {
    elapsed.current = 0;
    progress.setValue(autoAdvance ? 0 : 1);
  }, [autoAdvance, current, progress, restart]);

  // Runs the current card's bar; pausing keeps the time already spent.
  useEffect(() => {
    if (!running) return undefined;
    const startedAt = Date.now();
    const from = elapsed.current;
    progress.setValue(from / CARD_MS);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: Math.max(0, CARD_MS - from),
      easing: Easing.linear,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start(({ finished }) => {
      if (finished) goNextRef.current();
    });
    return () => {
      animation.stop();
      elapsed.current = Math.min(CARD_MS, from + Date.now() - startedAt);
      progress.setValue(elapsed.current / CARD_MS);
    };
  }, [current, progress, restart, running]);

  // Web keyboard: arrows move, space pauses, Escape closes.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') goNext();
      else if (event.key === 'ArrowLeft') goBack();
      else if (event.key === 'Escape') onClose();
      else if (event.key === ' ' && autoAdvance) {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [autoAdvance, goBack, goNext, onClose]);

  const Card = CARD_COMPONENTS[kind];
  const actions = wrapped && renderCardActions ? renderCardActions(kind) : null;

  return (
    <WrappedCardProvider width={width} reduceMotion={reduceMotion}>
      <View style={[styles.frame, { width, height }]}>
        {wrapped ? <Card key={kind} wrapped={wrapped} /> : <IntroCard key="intro" loading />}

        <View style={styles.zones}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous card"
            onPress={goBack}
            onLongPress={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            delayLongPress={HOLD_MS}
            style={styles.backZone}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next card"
            accessibilityState={{ disabled: isLast }}
            onPress={goNext}
            onLongPress={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            delayLongPress={HOLD_MS}
            style={styles.nextZone}
          />
        </View>

        <View style={styles.controls} pointerEvents="box-none">
          <View style={styles.bars} pointerEvents="none">
            {cards.map((card, cardIndex) => (
              <ProgressBar
                key={card}
                progress={progress}
                color={ink}
                state={cardIndex < current ? 'done' : cardIndex === current ? 'current' : 'todo'}
              />
            ))}
          </View>
          <View style={styles.buttons} pointerEvents="box-none">
            {autoAdvance ? (
              <PlayerButton label={paused ? 'Play' : 'Pause'} color={ink} onPress={() => setPaused((value) => !value)}>
                {paused ? <Play color={ink} size={18} fill={ink} /> : <Pause color={ink} size={18} fill={ink} />}
              </PlayerButton>
            ) : null}
            <PlayerButton label="Close Wrapped" color={ink} onPress={onClose}>
              <X color={ink} size={20} strokeWidth={2.5} />
            </PlayerButton>
          </View>
        </View>

        {actions ? (
          <View style={[styles.actions, { paddingHorizontal: sizes.pad, paddingBottom: sizes.pad * 0.6 }]} pointerEvents="box-none">
            {actions}
          </View>
        ) : null}
      </View>
    </WrappedCardProvider>
  );
};

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: Platform.OS === 'web' ? 18 : 0,
  },
  zones: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
  },
  backZone: {
    flex: 1,
  },
  nextZone: {
    flex: 2,
  },
  controls: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    gap: 6,
  },
  bars: {
    flexDirection: 'row',
    gap: 3,
  },
  track: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
  },
  rail: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.3,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
    transformOrigin: 'left',
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});
```

- [ ] **Step 4: Write the screen**

Create `src/screens/WrappedScreen.tsx`. While loading it shows the intro card ("Pouring your year"), which stays mounted when the year arrives.

```tsx
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';

import { CardShell } from '../components/wrapped/CardShell';
import { WrappedCardProvider } from '../components/wrapped/WrappedCardContext';
import { PlayerButton, WrappedPlayer } from '../components/wrapped/WrappedPlayer';
import { Body, Head } from '../components/wrapped/WrappedText';
import { getWrappedCardSize, wrappedColors } from '../components/wrapped/wrappedTheme';
import { getCurrentUserId } from '../lib/authSession';
import { useReducedMotion } from '../lib/useReducedMotion';
import { loadWrapped, WrappedLoad } from '../lib/wrappedApi';
import { fontFamily } from '../theme/typography';

type ScreenState = { status: 'loading' } | WrappedLoad;

const MessageCard = ({ title, body, onClose, action }: {
  title: string;
  body: string;
  onClose: () => void;
  action?: { label: string; onPress: () => void };
}) => (
  <CardShell kind="share">
    <View style={styles.messageClose}>
      <PlayerButton label="Close Wrapped" color={wrappedColors.foam} onPress={onClose}>
        <X color={wrappedColors.foam} size={20} strokeWidth={2.5} />
      </PlayerButton>
    </View>
    <View style={styles.message}>
      <Head accessibilityRole="header">{title}</Head>
      <Body>{body}</Body>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [styles.action, { opacity: pressed ? 0.75 : 1 }]}
        >
          <Head style={styles.actionLabel}>{action.label}</Head>
        </Pressable>
      ) : null}
    </View>
  </CardShell>
);

export const WrappedScreen = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<ScreenState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    getCurrentUserId()
      .then((userId) => (userId ? loadWrapped(userId) : { status: 'closed' as const }))
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((error) => {
        if (!cancelled) setState({ status: 'error', error });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainTabs');
  }, [navigation]);

  const card = getWrappedCardSize(
    window.width - insets.left - insets.right,
    window.height - insets.top - insets.bottom
  );

  let content: React.ReactNode;
  if (state.status === 'loading' || (state.status === 'ready' && state.wrapped.eligible)) {
    content = (
      <WrappedPlayer
        wrapped={state.status === 'ready' ? state.wrapped : null}
        width={card.width}
        height={card.height}
        reduceMotion={reduceMotion}
        onClose={close}
      />
    );
  } else {
    const message = state.status === 'ready'
      ? { title: 'Not enough nights for a Wrapped yet.', body: 'Three nights out in 2026 unlocks it. It updates every Monday.' }
      : state.status === 'closed'
        ? { title: 'Beerva Wrapped opens on Monday 14 December.', body: 'Your year in pints, ready to share.' }
        : { title: 'Your Wrapped didn’t load.', body: 'Check your connection and try again.' };
    content = (
      <WrappedCardProvider width={card.width} reduceMotion={reduceMotion}>
        <View style={[styles.messageFrame, { width: card.width, height: card.height }]}>
          <MessageCard
            title={message.title}
            body={message.body}
            onClose={close}
            action={state.status === 'error' ? { label: 'Try again', onPress: () => setAttempt((value) => value + 1) } : undefined}
          />
        </View>
      </WrappedCardProvider>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar barStyle="light-content" />
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: wrappedColors.stout,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageFrame: {
    overflow: 'hidden',
  },
  messageClose: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  message: {
    marginTop: 'auto',
    marginBottom: 'auto',
    gap: 16,
  },
  action: {
    alignSelf: 'flex-start',
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: wrappedColors.foam,
    justifyContent: 'center',
  },
  actionLabel: {
    color: wrappedColors.ink,
    fontFamily: fontFamily.display,
    fontSize: 20,
    lineHeight: 22,
  },
});
```

- [ ] **Step 5: Add the route**

In `src/navigation/RootNavigator.tsx`:

After `import { WeeklyRecapScreen } from '../screens/WeeklyRecapScreen';` add:

```tsx
import { WrappedScreen } from '../screens/WrappedScreen';
```

In `RootStackParamList`, after the `WeeklyRecap` line, add:

```tsx
  Wrapped: { notificationId?: string | null } | undefined;
```

In `linking.config.screens`, after `WeeklyRecap: 'recap/:weekStart?',` add:

```tsx
      Wrapped: 'wrapped',
```

In the `Stack.Navigator`, after `<Stack.Screen name="WeeklyRecap" component={WeeklyRecapScreen} />` add:

```tsx
                  <Stack.Screen name="Wrapped" component={WrappedScreen} options={{ animation: 'fade', contentStyle: { backgroundColor: '#1E1712' } }} />
```

- [ ] **Step 6: Add the admin preview button**

In `src/screens/AdminToolsScreen.tsx`, add `PartyPopper` to the lucide import:

```tsx
import { Archive, ArrowLeft, Beer, Camera, Check, ChevronDown, Edit3, ImagePlus, Megaphone, PartyPopper, Plus, RotateCcw, Search, ShieldCheck, Trophy, X } from 'lucide-react-native';
```

In the top bar, replace the right-hand placeholder:

```tsx
          <Text style={styles.screenSubtitle}>Official Beerva content</Text>
        </View>
        <View style={styles.iconButtonPlaceholder} />
      </View>
```

with:

```tsx
          <Text style={styles.screenSubtitle}>Official Beerva content</Text>
        </View>
        {/* Admins can open Wrapped before launch: get_wrapped answers them early. */}
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.navigate('Wrapped')}
          accessibilityRole="button"
          accessibilityLabel="Preview Beerva Wrapped"
        >
          <PartyPopper color={colors.text} size={20} />
        </TouchableOpacity>
      </View>
```

and delete the style that is no longer used:

```tsx
  iconButtonPlaceholder: {
    width: 38,
    height: 38,
  },
```

- [ ] **Step 7: Run the tests and the type check**

Run: `npm run test:wrapped-player`
Expected: eight `ok` lines, the last `ok   player: 7 s cards, labelled tap zones, hold and pause, Escape; screen states; /wrapped route`, then `wrapped player tests passed`.

Run: `npm run test:feature-reachability && npm run test:admin-tools`
Expected: `feature reachability checks passed (16 screens, 79 features)` and `admin tools checks passed`.

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 8: Commit**

```bash
git add src/components/wrapped/WrappedPlayer.tsx src/screens/WrappedScreen.tsx src/navigation/RootNavigator.tsx src/screens/AdminToolsScreen.tsx scripts/featureReachability.test.js scripts/wrappedPlayer.test.js
git commit -m "feat(wrapped): story player, Wrapped screen and admin preview"
```

---

### Task 6: Browser checks

**Files:**
- Modify: `scripts/qa/fixtures.js`
- Modify: `scripts/qa/checkNavigation.js`

- [ ] **Step 1: Add the fixture**

In `scripts/qa/fixtures.js`, add this right above `const rpc = {`:

```js
// tobi's Wrapped as get_wrapped returns it: every card has data, photos
// are left out so nothing reaches the network.
const wrappedRow = {
  year: 2026,
  cutoff: '2026-12-14T05:00:00+00:00',
  is_final: false,
  eligible: true,
  nights_out: 47,
  pints: { pints: 112.4, drinks: 160 },
  rank: { percent: 87 },
  top_beers: [
    { name: 'Tuborg Grøn', drinks: 58, pints: 41.2 },
    { name: 'Carlsberg Pilsner', drinks: 31, pints: 20.1 },
    { name: 'Mikkeller Peter Pale and Mary', drinks: 12, pints: 7.4 },
    { name: 'Guinness', drinks: 9, pints: 9 },
    { name: 'Heineken', drinks: 6, pints: 3.5 },
  ],
  strongest_beer: { name: 'Mikkeller Black', abv: 17.5, day: '2026-03-06', pub: 'Kroen' },
  split: { beer: 130, wine: 8, drink: 22 },
  shots: { jagerbombs: 9, sambucas: 4 },
  months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, pints: [6, 8, 9, 7, 10, 12, 18.4, 11, 9, 8, 9, 5][index], nights: [3, 4, 4, 3, 4, 5, 7, 4, 4, 3, 4, 2][index] })),
  first_beer: { median_minutes: 885, p25_minutes: 840, p75_minutes: 990 },
  biggest_night: { day: '2026-07-18', units: 17.2, pints: 4.8, pubs: ['Bodega', 'Kroen'], photo_url: null },
  streak: { weeks: 9, start: '2026-06-01', end: '2026-08-02' },
  top_pubs: { pubs: [
    { name: 'Kroen', nights: 19, pints: 44.1 },
    { name: 'Bodega', nights: 11, pints: 25.3 },
    { name: 'Næste Bar', nights: 6, pints: 12 },
    { name: 'Søgaards Bryghus', nights: 4, pints: 9.2 },
    { name: 'Irish House', nights: 3, pints: 6.1 },
  ], photo_url: null },
  pub_crowns: ['Bodega'],
  hangovers: { average: 5.2, mornings: 14, worst_score: 9, worst_morning: '2026-08-16' },
  most_cheered: { post_type: 'session', post_id: 'qa-cheered', cheers: 12, comments: 3, day: '2026-07-18', pub: 'Kroen', photo_url: null },
  personality: { type: 'loyalist', top_beer: 'Tuborg Grøn', top_beer_share: 0.52, distinct_beers: 14, distinct_pubs: 9, crawl_nights: 2, median_first_minutes: 885, weekend_share: 0.7, shot_share: 0.08, active_months: 12 },
  beerva: { people: 64, pints: 3120.6, top_beer: 'Tuborg Grøn', top_pub: 'Kroen' },
};
```

Add this entry at the end of the `rpc` object, after `cancel_mate_challenge: () => null,`:

```js
  get_wrapped: () => wrappedRow,
```

and export it:

```js
module.exports = { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE, wrappedRow };
```

- [ ] **Step 2: Let flows override RPCs and reduce motion**

In `scripts/qa/checkNavigation.js`, import the fixture:

```js
const { ME, MADS, profiles, feedSessions, challenge, rpc, tables, activeSession, activeSessionBeers, LIVE_SESSION_ID, MATE, wrappedRow } = require('./fixtures');
```

Replace the first two lines of `openContext`:

```js
const openContext = async (browser, { activeSessionStartedAt = null, isAdmin = false, fixedTime = null, crawl = false } = {}) => {
```

```js
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
```

with:

```js
const openContext = async (browser, { activeSessionStartedAt = null, isAdmin = false, fixedTime = null, crawl = false, rpcOverrides = {}, reducedMotion = false } = {}) => {
```

```js
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
```

and, in the RPC branch, replace:

```js
      return reply(rpc[name] ? rpc[name](body) : []);
```

with:

```js
      const handler = rpcOverrides[name] || rpc[name];
      return reply(handler ? handler(body) : []);
```

- [ ] **Step 3: Add the flows**

In `scripts/qa/checkNavigation.js`, add these flows right above `    assert.deepEqual(boundaryErrors, [], 'no flow hit the error screen');`:

```js
    // 38. Wrapped: the story player taps, holds, pauses and remembers the week.
    {
      const { context, page, errors } = await openContext(browser, { fixedTime: '2026-12-16T19:00:00Z' });
      let calls = 0;
      await page.route('**/rest/v1/rpc/get_wrapped', (route) => {
        calls += 1;
        return route.fallback();
      });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      const next = page.getByRole('button', { name: 'Next card' });
      const previous = page.getByRole('button', { name: 'Previous card' });
      await next.click();
      await page.getByText('You went out', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByText('Counted up to Mon 14 Dec. It updates every Monday.', { exact: true }).waitFor({ timeout: 5000 });
      await previous.click();
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 5000 });
      ok('Wrapped opens at /wrapped, taps right to go on and left to go back');

      // The intro card moves on by itself after 7 seconds.
      await next.click();
      await page.getByText('You went out', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByText('You drank', { exact: true }).waitFor({ timeout: 9000 });
      ok('a card moves on by itself after 7 seconds');

      // Pausing keeps the card past its 7 seconds; the button says Play.
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: 'Play' }).waitFor({ timeout: 2000 });
      await page.waitForTimeout(8000);
      assert.ok(await page.getByText('You drank', { exact: true }).isVisible(), 'a paused card stays');
      await page.getByRole('button', { name: 'Play' }).click();
      await page.getByRole('button', { name: 'Pause' }).waitFor({ timeout: 2000 });
      ok('Pause holds the card and the button turns into Play');

      // Holding the right side pauses as well.
      await next.click();
      await page.getByText('You drank more pints than', { exact: true }).waitFor({ timeout: 5000 });
      const box = await next.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(8000);
      assert.ok(await page.getByText('You drank more pints than', { exact: true }).isVisible(), 'holding keeps the card');
      await page.mouse.up();
      ok('holding a card pauses it');

      // The week's copy is saved: a reload shows it without a second fetch.
      assert.equal(calls, 1, 'one get_wrapped call');
      const saved = await page.evaluate((key) => window.localStorage.getItem(key), `beerva.wrapped.2026.${ME}`);
      assert.ok(saved && JSON.parse(saved).cutoff === wrappedRow.cutoff, 'the Wrapped is saved with its cutoff');
      await page.reload();
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(calls, 1, 'the saved copy is used for the rest of the week');
      ok('the Wrapped is fetched once a week and saved on the device');

      await page.getByRole('button', { name: 'Close Wrapped' }).click();
      await page.getByRole('tab', { name: /^Home/ }).waitFor({ timeout: 10000 });
      ok('Close leaves Wrapped');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 39. Wrapped with reduced motion: final numbers at once and no auto-advance.
    {
      const { context, page, errors } = await openContext(browser, { fixedTime: '2026-12-16T19:00:00Z', reducedMotion: true });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Tap to start', { exact: true }).waitFor({ timeout: 20000 });
      assert.equal(await page.getByRole('button', { name: 'Pause' }).count(), 0, 'nothing to pause');
      await page.waitForTimeout(8000);
      assert.ok(await page.getByText('Tap to start', { exact: true }).isVisible(), 'the intro waits for a tap');
      await page.getByRole('button', { name: 'Next card' }).click();
      await page.getByText('47', { exact: true }).waitFor({ timeout: 2000 });
      ok('reduced motion shows the final numbers at once and waits for a tap');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 40. Wrapped for someone with fewer than three nights.
    {
      const { context, page, errors } = await openContext(browser, {
        fixedTime: '2026-12-16T19:00:00Z',
        rpcOverrides: { get_wrapped: () => ({ year: 2026, cutoff: wrappedRow.cutoff, is_final: false, eligible: false, nights_out: 2 }) },
      });
      await page.goto(`${base}/wrapped`);
      await page.getByText('Not enough nights for a Wrapped yet.', { exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Three nights out in 2026 unlocks it. It updates every Monday.', { exact: true }).waitFor({ timeout: 5000 });
      ok('fewer than three nights shows the not-enough-nights card');
      assert.deepEqual(errors, []);
      await context.close();
    }
```

- [ ] **Step 4: Build and run**

Run: `npm run build:web`
Expected: ends with `Exported: dist` and the service-worker line.

Run: `npm run qa:navigation`
Expected: every existing line still `ok`, plus:

```
ok   Wrapped opens at /wrapped, taps right to go on and left to go back
ok   a card moves on by itself after 7 seconds
ok   Pause holds the card and the button turns into Play
ok   holding a card pauses it
ok   the Wrapped is fetched once a week and saved on the device
ok   Close leaves Wrapped
ok   reduced motion shows the final numbers at once and waits for a tap
ok   fewer than three nights shows the not-enough-nights card

navigation checks passed (50)
```

- [ ] **Step 5: Look at every card**

Run `npm run web`, sign in as an admin, open Admin Tools and tap the party-popper button. Tap through all cards on a 390 px wide window and on a desktop window. Check that no text is clipped or overlapped, and that the giant numbers stay on one line.

- [ ] **Step 6: Commit**

```bash
git add scripts/qa/fixtures.js scripts/qa/checkNavigation.js
git commit -m "test(wrapped): browser checks for the story player"
```

---

## Done When

- `npm run test:wrapped`, `npm run test:wrapped-player`, `npm run test:feature-reachability` and `npm run test:admin-tools` pass.
- `npx tsc --noEmit -p .` prints nothing.
- `npm run qa:navigation` passes with 50 checks.
- An admin can open `/wrapped` from Admin Tools and tap through every card. Everyone else sees the closed card until 14 December.
