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
