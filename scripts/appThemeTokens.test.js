const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTypeScriptModule } = require('./loadTypeScriptModule');

const root = path.resolve(__dirname, '..');
const readSource = (relativePath) => fs.readFileSync(path.resolve(root, relativePath), 'utf8');

const colorsSource = readSource('src/theme/colors.ts');
const typographySource = readSource('src/theme/typography.ts');
const layoutSource = readSource('src/theme/layout.ts');
const feedCardSource = readSource('src/theme/feedCard.ts');
const surfaceSource = readSource('src/components/Surface.tsx');
const appSource = readSource('App.tsx');

// --- Structure: shared surfaces point at one palette (unchanged contract) ---
assert.match(colorsSource, /card:\s*appThemeColors\.card/, 'shared card color should point at the app card surface');
assert.match(colorsSource, /surface:\s*appThemeColors\.inset/, 'shared inset surface should point at the app inset surface');
assert.match(colorsSource, /surfaceRaised:\s*appThemeColors\.floating/, 'raised surfaces should use the floating surface');
assert.match(colorsSource, /border:\s*appThemeColors\.border/, 'strong borders should use the app border');
assert.match(colorsSource, /borderSoft:\s*appThemeColors\.divider/, 'soft borders should use the app divider');

// --- Bar tab palette (redesign Phase 1) ---
assert.match(colorsSource, /export const barTabPalette = \{/, 'the bar tab palette is the single source of colour');
assert.match(colorsSource, /card:\s*barTabPalette\.table/, 'cards sit on the table surface');
assert.match(colorsSource, /inset:\s*barTabPalette\.tableSunk/, 'insets are sunk into the table');
assert.match(colorsSource, /floating:\s*barTabPalette\.tableRaised/, 'floating chrome is the raised table');
assert.match(colorsSource, /background:\s*barTabPalette\.room/, 'the app background is the room');
assert.match(colorsSource, /primary:\s*barTabPalette\.brass/, 'the one accent is brass');

const { barTabPalette, colors } = loadTypeScriptModule('src/theme/colors.ts');

const toLinear = (channel) => {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex) => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(match, `${hex} should be a 6-digit hex colour`);
  const value = parseInt(match[1], 16);
  return 0.2126 * toLinear((value >> 16) & 255) + 0.7152 * toLinear((value >> 8) & 255) + 0.0722 * toLinear(value & 255);
};
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
const expectContrast = (fg, bg, min, label) => {
  const ratio = contrast(barTabPalette[fg], barTabPalette[bg]);
  assert.ok(ratio >= min, `${label}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, needs ${min}:1`);
};

['room', 'table', 'tableRaised'].forEach((surface) => {
  expectContrast('text', surface, 7, 'body text');
  expectContrast('textMuted', surface, 4.5, 'secondary text');
  expectContrast('textSubtle', surface, 4.5, 'timestamps');
  expectContrast('brass', surface, 3, 'brass icons and large text');
});
expectContrast('brassInk', 'brass', 4.5, 'text on brass buttons');
expectContrast('paperInk', 'paper', 7, 'receipt text');
expectContrast('paperMuted', 'paper', 4.5, 'receipt secondary text');

Object.entries(barTabPalette).forEach(([name, value]) => {
  if (!value.startsWith('#')) return;
  assert.ok(!/^#(000000|ffffff)$/i.test(value), `${name} should be warm-tinted, never pure black or white`);
});
assert.equal(colors.text, barTabPalette.text);

// --- No leftover navy/slate literals anywhere in the app ---
const NAVY = /#0D121A|#172238|#0F172A|#1E293B|#F8FAFC|#94A3B8|#64748B|#9AA7BA|rgba\(\s*(2,\s*6,\s*23|15,\s*23,\s*42|148,\s*163,\s*184|18,\s*24,\s*38)\s*,/i;
// The roulette wheel and the fake beer keep their own deliberate palettes.
const OWN_PALETTE = new Set(['src/components/PubRouletteModal.tsx', 'src/components/FakeBeerVisual.tsx', 'src/screens/FakeBeerScreen.tsx']);
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const relative = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return entry.name === 'graphify-out' ? [] : walk(relative);
  return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
});
const sourceFiles = walk('src');
sourceFiles.filter((file) => !OWN_PALETTE.has(file)).forEach((file) => {
  const match = readSource(file).match(NAVY);
  assert.ok(!match, `${file} still uses the old navy/slate colour ${match && match[0]}`);
});

// --- Type: display face for headings and numbers, tokens for colour ---
assert.match(typographySource, /display:\s*'BigShouldersDisplay_800ExtraBold'/, 'display face is Big Shoulders Display');
assert.match(typographySource, /displayNumber:\s*'BigShouldersDisplay_700Bold'/, 'numbers use the display face');
assert.match(typographySource, /h1:\s*\{[\s\S]*?fontFamily:\s*fontFamily\.display/, 'h1 uses the display face');
assert.match(typographySource, /h2:\s*\{[\s\S]*?fontFamily:\s*fontFamily\.display/, 'h2 uses the display face');
assert.match(typographySource, /number:\s*\{[\s\S]*?fontVariant:\s*\['tabular-nums'\]/, 'numbers line up in columns');
assert.doesNotMatch(typographySource, /#[0-9A-Fa-f]{6}/, 'typography takes its colours from the palette');
assert.match(appSource, /BigShouldersDisplay_800ExtraBold:\s*require\('@expo-google-fonts\/big-shoulders-display\/BigShouldersDisplay_800ExtraBold\.ttf'\)/, 'App loads the display face');
assert.match(appSource, /BigShouldersDisplay_700Bold:\s*require\('@expo-google-fonts\/big-shoulders-display\/BigShouldersDisplay_700Bold\.ttf'\)/, 'App loads the number face');
assert.doesNotMatch(layoutSource, /rgba\(2,\s*6,\s*23/, 'shadows are warm');

// --- Sentence case: no small all-caps labels ---
sourceFiles.forEach((file) => {
  assert.doesNotMatch(readSource(file), /textTransform:\s*'uppercase'/, `${file} should not uppercase labels`);
});

// --- Shared feed tokens still consume the palette ---
assert.match(feedCardSource, /import \{ colors \} from '\.\/colors';/, 'feed card tokens should consume shared app theme colors');
assert.match(feedCardSource, /card:\s*colors\.card/, 'feed cards should use the shared app card surface');
assert.match(feedCardSource, /statBackground:\s*colors\.cardMuted/, 'feed stat surfaces should use the shared app inset surface');
assert.match(surfaceSource, /backgroundColor:\s*colors\.card/, 'Surface default should use the shared card surface');
assert.match(surfaceSource, /backgroundColor:\s*colors\.surfaceRaised/, 'Surface raised variant should use the shared floating surface');
assert.match(surfaceSource, /borderColor:\s*colors\.borderSoft/, 'Surface should keep the shared divider border');

console.log('app theme token checks passed');
