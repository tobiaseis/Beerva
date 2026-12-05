// Supabase records a migration by the number before the first underscore.
// Two files with the same number share one record: `supabase db push` either
// fails on the second or treats it as already applied and skips it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const files = fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();

// Already applied in production under the shared number; renaming them now
// would make the CLI apply them a second time.
const knownDuplicates = new Set(['20260605120000']);

const byVersion = new Map();
for (const name of files) {
  const match = name.match(/^(\d{14})_[a-z0-9_]+\.sql$/);
  assert.ok(match, `${name} should be named <14-digit timestamp>_<name>.sql`);
  const list = byVersion.get(match[1]) ?? [];
  list.push(name);
  byVersion.set(match[1], list);
}

for (const [version, names] of byVersion) {
  if (names.length > 1 && !knownDuplicates.has(version)) {
    assert.fail(`migration version ${version} is used by more than one file: ${names.join(', ')}`);
  }
}

console.log(`migration versions are unique (${files.length} files)`);
