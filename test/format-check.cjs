/**
 * Numbering-rule checks for the plugin.
 *
 * The bundle's formatting section is self-contained — its only dependency is
 * `window.__ModuleLoader__` — so it is evaluated here directly and asserted
 * against the display rule the plugin promises:
 *
 *   - one decimal place, in the largest applicable unit (兆 / 亿 / 万)
 *   - a count below 10,000 keeps the shipped rendering
 *   - a `tok/s` rate is never a count
 *
 * Run with `node test/format-check.cjs`.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'client.js'), 'utf8');
const start = source.indexOf('/** Native Chinese myriad units');
const end = source.indexOf('/**\n     * Find the token surface');
assert.ok(start !== -1 && end > start, 'located the formatting section');

const helpers = new Function(`${source.slice(start, end)}
  return { chineseUnitDigits, chineseTokenText, chinesePanelNumber, chineseCompactReading, chineseBareReading, chineseSessionReading, chineseTextNode, setFractionDigits };`)();

/** The compact trigger of a turn actions row: `N`, a magnitude letter, and the unit. */
const turnTrigger = (text) => helpers.chineseTextNode(text, 'reading');
/** The composer usage pill, which carries its own unit. */
const pill = (text) => helpers.chineseTextNode(text, 'unit');
/** The composer usage pill, whose dialog prints the projected exact total. */
const session = (text, total) => helpers.chineseTextNode(text, 'session', total);
/** A token accounting dialog row, whose text does not repeat the unit. */
const dialog = (text) => helpers.chineseTextNode(text, 'exact');

const cases = [
  // The requested change: turn-toolbar totals read in 万/亿 with one decimal.
  ['a turn total in millions', turnTrigger('1.2M tok'), '120.0万 tok'],
  ['a turn total in thousands', turnTrigger('12.3K tok'), '1.2万 tok'],
  ['a turn total just over ten thousand', turnTrigger('10.5K tok'), '1.1万 tok'],
  ['a turn total below ten thousand', turnTrigger('9.9K tok'), null],
  ['a compact reading without its unit', turnTrigger('1.2M'), '120.0万'],
  ['a compact reading with its unit', turnTrigger('1.2M tok'), '120.0万 tok'],
  ['the shipped chip label survives the rewrite', turnTrigger('用量 16.6M tok'), '用量 1660.0万 tok'],
  ['a compact reading inside a word is not a count', turnTrigger('abc1.2M'), null],
  ['a hyphenated compound is not a count', turnTrigger('1.2M-token budget'), null],
  ['a compact rate is not a count', turnTrigger('12.5K tok/s'), null],
  ['a plural noun is not a count', turnTrigger('1.2M tokens'), null],

  // The composer pill and other exact renderings.
  ['the requested example', pill('123,456,789 tok'), '1.2亿 tok'],
  ['ten thousand', pill('10,000 tok'), '1.0万 tok'],
  ['the 万 boundary', pill('9,999 tok'), null],
  ['three digits', pill('517 tok'), null],
  ['a compact pill', pill('1.2M tok'), '120.0万 tok'],
  ['a rate keeps its suffix', pill('12.5 tok/s'), null],
  ['a rate with a magnitude letter', pill('12.5K tok/s'), null],

  // The composer session pill must show the dialog's exact projected total.
  ['the session pill uses the dialog total', session('2.4M tok', 2418325), '241.8万 tok'],
  ['the session pill falls back without a projection', session('2.4M tok', undefined), '240.0万 tok'],
  ['the session pill groups a total below the myriad', session('8.2K tok', 8192), '8,192 tok'],
  ['the session pill leaves the cache-hit text alone', session('缓存命中 99.9%', 2418325), null],
  ['the session pill leaves a rate alone', session('12.5K tok/s', 2418325), null],

  // Dialog rows and tooltip headers.
  ['a dialog row', dialog('123,456,789'), '1.2亿'],
  ['a dialog row below the myriad', dialog('8,192'), null],
  ['a context reading keeps its tilde', dialog('~250,000'), '~25.0万'],
  ['a rate is not a dialog row', dialog('12.5'), null],
  ['a dialog sum without separators', dialog('1800000'), '180.0万'],

  // Rounding, unit selection, and the constant decimal.
  ['rounds up across a unit', pill('99,999,999 tok'), '1.0亿 tok'],
  ['rounds a tenth up', pill('1,234,567 tok'), '123.5万 tok'],
  ['rounds a tenth down', pill('9,849,999 tok'), '985.0万 tok'],
  ['a whole reading keeps its decimal', pill('12,000,000 tok'), '1200.0万 tok'],
  ['trillions use 兆', pill('1,234,500,000,000 tok'), '1.2兆 tok'],
];

let failed = 0;
for (const [name, actual, expected] of cases) {
  const ok = actual === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
}

// The settings row chooses 0..3 decimal places; the rule must follow it and
// clamp anything outside the offered range.
const digitCases = [
  [0, 12345678, '1235万'],
  [1, 12345678, '1234.6万'],
  [2, 12345678, '1234.57万'],
  [3, 12345678, '1234.568万'],
  [0, 12000000, '1200万'],
  [2, 12000000, '1200.00万'],
  [0, 99999999, '1亿'],
  [3, 99999999, '1.000亿'],
];
for (const [digits, value, expected] of digitCases) {
  helpers.setFractionDigits(digits);
  const actual = helpers.chineseUnitDigits(value);
  const ok = actual === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${digits} decimals of ${value}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
}
assert.equal(helpers.setFractionDigits(9), 3, 'clamps above the offered range');
assert.equal(helpers.setFractionDigits(-2), 0, 'clamps negative input to zero');
assert.equal(helpers.setFractionDigits('x'), 1, 'non-numeric input restores the default');
helpers.setFractionDigits(1);
assert.equal(helpers.chineseUnitDigits(12345678), '1234.6万', 'the default keeps one decimal');

assert.equal(helpers.chineseUnitDigits(9999), null, 'below ten thousand has no myriad part');
assert.equal(helpers.chineseUnitDigits(1_0000), '1.0万', 'the 万 boundary reading');
assert.equal(helpers.chineseUnitDigits(1_2345_6789), '1.2亿', 'one decimal at 亿 scale');
assert.equal(helpers.chineseUnitDigits(1_2345_0000_0000), '1.2兆', 'one decimal at 兆 scale');

console.log(failed === 0 ? 'ALL FORMAT CASES PASS' : `${failed} FORMAT CASES FAILED`);
process.exitCode = failed === 0 ? 0 : 1;
