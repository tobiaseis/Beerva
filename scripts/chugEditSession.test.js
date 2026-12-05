const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const editSource = fs.readFileSync(path.resolve(__dirname, '..', 'src/screens/EditSessionScreen.tsx'), 'utf8');

assert.match(editSource, /ChugAttemptModal/, 'edit screen should render the chug modal');
assert.match(editSource, /import \{ ChugBottleButton \} from '\.\.\/components\/ChugBottleButton';/, 'edit screen should import the shared bottle button');
assert.match(editSource, /<ChugBottleButton onPress=\{openChugFlow\} disabled=\{saving\} style=\{styles\.chugBottleMargin\} \/>/, 'edit screen should render the shared bottle button');
const addBoozeIndex = editSource.indexOf('submitLabel="Add Booze"');
const chugPanelIndex = editSource.indexOf('<ChugBottleButton');
const detailsIndex = editSource.indexOf('<Text style={styles.sectionTitle}>Details</Text>');
assert.ok(
  addBoozeIndex !== -1 && chugPanelIndex > addBoozeIndex && detailsIndex > chugPanelIndex,
  'edit chug panel should sit between Add Booze and Details'
);

console.log('chug edit session checks passed');
