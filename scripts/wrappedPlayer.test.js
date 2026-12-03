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

console.log('\nwrapped player tests passed');
