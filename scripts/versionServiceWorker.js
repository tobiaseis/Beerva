// Runs after `expo export`. Writes into dist/sw.js the two things the service
// worker needs to cache this build as one complete version:
//   CACHE_NAME      a name that changes whenever any file of the build changes
//   VERSION_ASSETS  every script, stylesheet and font of the build
// The service worker caches index.html only together with all of these, so it
// can never serve a page whose JavaScript is missing.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CACHE_NAME_PATTERN = /const CACHE_NAME = '[^']*';/;
const VERSION_ASSETS_PATTERN = /const VERSION_ASSETS = \[[^\]]*\];/;

const listFiles = (dir, prefix = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
  return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative];
});

const isVersionAsset = (file) => (
  (file.startsWith('_expo/static/') && /\.(js|css)$/.test(file))
  || (file.startsWith('assets/') && /\.(ttf|otf|woff2?)$/i.test(file))
);

// Same-origin scripts the page loads at startup, as the service worker reads them.
const startupScriptsOf = (html) => [...html.matchAll(/<script[^>]*\ssrc="(\/[^"]+)"/g)].map((match) => match[1]);

const versionServiceWorker = (distDir) => {
  const swPath = path.join(distDir, 'sw.js');

  if (!fs.existsSync(swPath)) {
    console.warn('versionServiceWorker: dist/sw.js not found. Skipping versioning.');
    return null;
  }

  const files = listFiles(distDir).filter((file) => file !== 'sw.js').sort();
  const assets = files.filter(isVersionAsset).map((file) => `/${file}`).sort();

  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const missing = startupScriptsOf(indexHtml).filter((script) => !assets.includes(script));
  if (missing.length) {
    throw new Error(`versionServiceWorker: index.html loads ${missing.join(', ')}, which is not in the build`);
  }

  const swContent = fs.readFileSync(swPath, 'utf8');
  // A sw.js that cannot be versioned would never update on phones, so fail the
  // build rather than ship it.
  if (!CACHE_NAME_PATTERN.test(swContent) || !VERSION_ASSETS_PATTERN.test(swContent)) {
    throw new Error('versionServiceWorker: dist/sw.js has no CACHE_NAME / VERSION_ASSETS placeholders to fill in');
  }

  // Any changed file, the service worker included, makes a new version.
  const hash = crypto.createHash('sha256');
  hash.update(swContent);
  for (const file of files) {
    hash.update(file);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(distDir, file)));
    hash.update('\0');
  }
  const cacheName = `beerva-shell-${hash.digest('hex').slice(0, 16)}`;

  const updatedContent = swContent
    .replace(CACHE_NAME_PATTERN, `const CACHE_NAME = '${cacheName}';`)
    .replace(VERSION_ASSETS_PATTERN, () => `const VERSION_ASSETS = ${JSON.stringify(assets)};`);
  fs.writeFileSync(swPath, updatedContent, 'utf8');
  return { cacheName, assets };
};

module.exports = { versionServiceWorker };

if (require.main === module) {
  try {
    const result = versionServiceWorker(path.join(__dirname, '..', 'dist'));
    if (result) {
      console.log(`Successfully versioned Service Worker to: ${result.cacheName} (${result.assets.length} files cached per version)`);
    }
  } catch (error) {
    console.error('Error versioning Service Worker:', error);
    process.exit(1);
  }
}
