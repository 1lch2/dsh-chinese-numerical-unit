/**
 * DOM-behavior checks for the plugin's rewriting pass.
 *
 * `format-check.cjs` covers the number rule; this file covers which text nodes
 * the rule is allowed to touch. The bug class here is a *false positive* — a
 * document line, a code block, or ordinary prose that looks like a token
 * reading — so the checks build a minimal fake DOM around `rewriteSubtree`.
 *
 * Run with `node test/dom-check.cjs`.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'client.js'), 'utf8');
const start = source.indexOf('/** Native Chinese myriad units');
const end = source.indexOf('/** Page-level watcher');
assert.ok(start !== -1 && end > start, 'located the rewriting section');

/**
 * Build one fake element or text node.
 *
 * `computedStyleMap` defaults to `normal` so the fallback surface can be tested
 * both ways; `markTabular` flips an element's own computed value.
 * @param name - tag name, or `#text` for a text node.
 * @param text - a text node's value.
 * @param attributes - attribute names to present.
 * @param children - child fake nodes.
 * @returns the fake node.
 */
function build(name, text, attributes, children) {
  const node = {
    nodeType: name === '#text' ? 3 : 1,
    nodeName: name === '#text' ? '#text' : name,
    nodeValue: name === '#text' ? text : null,
    parentElement: null,
    childNodes: [],
    attributes: attributes ?? [],
    numericStyle: 'normal',
  };
  // Derived, never cached: the real DOM reflects a rewritten text node at once,
  // and the surface marker reads ancestors' text. A copy taken at construction
  // hid the chip's own 万 reading, which is exactly what used to reclassify the
  // chip as a dialog number on a later pass.
  Object.defineProperty(node, 'textContent', {
    configurable: true,
    get() {
      if (node.nodeType === 3) return node.nodeValue ?? '';
      return node.childNodes.map((child) => child.textContent).join('');
    },
  });
  for (const child of children ?? []) {
    child.parentElement = name === '#text' ? null : node;
    node.childNodes.push(child);
  }
  // Attributes are `name` or `name=value`; the turn tail carries its number.
  node.getAttribute = (key) => {
    for (const attribute of node.attributes) {
      const equals = attribute.indexOf('=');
      if (equals === -1) {
        if (attribute === key) return '';
      } else if (attribute.slice(0, equals) === key) {
        return attribute.slice(equals + 1);
      }
    }
    return null;
  };
  // Attribute selectors must work: the dialog marker is one, and a
  // tag-name-only stub would let the dialog case pass for the wrong reason.
  node.matches = (selector) => selector.split(',').some((part) => {
    const trimmed = part.trim();
    if (trimmed.startsWith('[')) return node.getAttribute(trimmed.slice(1, -1)) !== null;
    return trimmed === name;
  });
  node.closest = (selector) => {
    const parts = selector.split(',').map((part) => part.trim());
    for (let current = node; current !== null; current = current.parentElement) {
      if (current.nodeType !== 1) continue;
      if (parts.some((part) => current.matches(part))) return current;
    }
    return null;
  };
  node.computedStyleMap = () => new Map([['font-variant-numeric', node.numericStyle]]);
  return node;
}

/** Give one element the tabular figure style a pill puts on its digits span. */
function markTabular(element) {
  element.numericStyle = 'tabular-nums';
  return element;
}

/** Give one element the browser's CSSKeywordValue shape for the figure style. */
function markKeywordStyle(element, value) {
  element.numericStyle = { toString: () => value };
  return element;
}

/** Depth-first text nodes, the order `createTreeWalker` yields. */
function textNodesOf(root) {
  const out = [];
  const visit = (node) => {
    if (node.nodeType === 3) {
      out.push(node);
      return;
    }
    for (const child of node.childNodes) visit(child);
  };
  visit(root);
  return out;
}

const fakeDocument = {
  body: null,
  createTreeWalker(root) {
    const nodes = textNodesOf(root);
    let index = 0;
    return { nextNode: () => (index < nodes.length ? nodes[index++] : null) };
  },
};

const sandbox = { document: fakeDocument, NodeFilter: { SHOW_TEXT: 4 } };
const helpers = new Function(
  'document',
  'NodeFilter',
  `${source.slice(start, end)}
   return {
     rewriteSubtree, rememberChat, rememberSessionUsage, sessionTokenTotal,
     resolveTurnTotal, chineseExactCount, rescanSurfaces,
   };`,
)(sandbox.document, sandbox.NodeFilter);
const { rewriteSubtree, rememberChat, rememberSessionUsage } = helpers;

/** Point the fake document at a fixed set of surface roots for a rescan. */
function stubSurfaces(roots) {
  fakeDocument.body = { querySelectorAll: () => roots };
}

/** The Markdown preview's own source line: what the sidebar showed before the fix. */
const DOCUMENT_LINE = '123,456,789 tok   ->   1.2亿 tok';

/** A fenced code block inside the sidebar's Markdown preview tree. */
function markdownPreview(line) {
  return build('div', null, ['data-document-markdown'], [
    build('pre', null, [], [build('code', null, [], [build('#text', line)])]),
  ]);
}

/** A fenced code block in a chat reply. */
function chatCodeBlock(line) {
  return build('div', null, [], [build('pre', null, [], [build('code', null, [], [build('#text', line)])])]);
}

/** Ordinary prose: no marker, no tabular figures. */
function proseParagraph(line) {
  return build('p', null, [], [build('#text', line)]);
}

/** The turn actions pill: a tabular digits span inside the action's button. */
function turnActionReading(line) {
  return build('div', null, [], [
    build('button', null, [], [markTabular(build('span', null, [], [build('#text', line)]))]),
  ]);
}

/** The same pill inside a rendered turn tail, which carries the turn number. */
function turnTailChip(turn, line) {
  return build('div', null, [`data-turn-tail=${turn}`], [
    build('div', null, [], [
      build('button', null, [], [markTabular(build('span', null, [], [build('#text', line)]))]),
    ]),
  ]);
}

/** A button whose figure style is the browser's CSSKeywordValue object shape. */
function keywordActionReading(styleValue, line) {
  return build('div', null, [], [
    build('button', null, [], [
      markKeywordStyle(build('span', null, [], [build('#text', line)]), styleValue),
    ]),
  ]);
}

/**
 * A Chat snapshot shaped like the documented contract, holding one turn's exact
 * accounting the way the shipped dialog reads it.
 * @param entries - turn number to exact total.
 * @returns a minimal `ChatSnapshot`.
 */
function chatSnapshot(entries) {
  const byTurn = new Map(Object.entries(entries).map(([turn, total]) => [Number(turn), total]));
  return {
    locations: {
      getTurn: (turn) => (byTurn.has(turn) ? [`turn-tail:${turn}`] : []),
    },
    nodes: {
      get: (key) => {
        const turn = Number(String(key).split(':')[1]);
        if (!byTurn.has(turn)) return undefined;
        return { kind: 'turn-tail', data: { turn, tokenUsage: { totalTokens: byTurn.get(turn) } } };
      },
    },
    legacy: { nodes: [], turnEnds: new Map() },
  };
}

/** A button whose text has no tabular figure styling: a control, not a reading. */
function plainButton(line) {
  return build('div', null, [], [build('button', null, [], [build('#text', line)])]);
}

/** The composer usage pill, marked by its renderer hook. */
function composerPill(line) {
  return build('div', null, ['data-composer-stat'], [build('span', null, [], [build('#text', line)])]);
}

/** The composer's session usage pill: its stat id selects the projected total. */
function composerUsagePill(line) {
  return build('div', null, ['data-composer-stat=usage'], [build('span', null, [], [build('#text', line)])]);
}

/** The composer's activity pill: counts and speed keep the shipped rule. */
function composerActivityPill(line) {
  return build('div', null, ['data-composer-stat=activity'], [build('span', null, [], [build('#text', line)])]);
}

/** A token accounting dialog row. */
function usageDialog(line) {
  return build('dl', null, ['data-session-stats-usage'], [build('dd', null, [], [build('#text', line)])]);
}

const cases = [
  ['the Markdown preview keeps its source line', markdownPreview(DOCUMENT_LINE), DOCUMENT_LINE],
  ['a preview code fence keeps a lone reading', markdownPreview('1.2M tok'), '1.2M tok'],
  ['a chat code block renders verbatim', chatCodeBlock('12.3K tok'), '12.3K tok'],
  ['a plain paragraph is left alone', proseParagraph('1.2M tok'), '1.2M tok'],
  [
    'a long prefix in a tabular button is content',
    turnActionReading('本轮对话合计消耗 1.2M tok'),
    '本轮对话合计消耗 1.2M tok',
  ],
  ['a prefix carrying its own figure is content', turnActionReading('第 3 步 1.2M tok'), '第 3 步 1.2M tok'],
  ['plain text inside a button is left alone', plainButton('1.2M tok'), '1.2M tok'],
  ['the turn actions reading still converts', turnActionReading('1.2M tok'), '120.0万 tok'],
  ['the shipped turn usage chip converts', turnActionReading('用量 16.6M tok'), '用量 1660.0万 tok'],
  ['the shipped chip converts an exact figure', turnActionReading('用量 12,345,678 tok'), '用量 1234.6万 tok'],
  ['the composer pill still converts', composerPill('123,456,789 tok'), '1.2亿 tok'],
  ['the usage dialog row still converts', usageDialog('123,456,789'), '1.2亿'],
];

let failed = 0;
for (const [name, tree, expected] of cases) {
  rewriteSubtree(tree);
  const actual = textNodesOf(tree).map((node) => node.nodeValue).join('');
  const ok = actual === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
}

// ── The turn chip must show the dialog's exact total, not dsh's rounded text ──

/** Rewrite one tree and return its text. */
function rewriteAndRead(tree) {
  rewriteSubtree(tree);
  return textNodesOf(tree).map((node) => node.nodeValue).join('');
}

/** Compare one scenario and report it in the same shape as the fixed cases. */
function check(name, actual, expected) {
  const ok = actual === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`);
}

const EXACT_TOTAL = 25682000;

rememberChat(chatSnapshot({ 3: EXACT_TOTAL }));
check(
  'a turn chip uses the exact total from the snapshot',
  rewriteAndRead(turnTailChip(3, '用量 25.7M tok')),
  '用量 2568.2万 tok',
);
check('the resolver finds the turn tail through the location index', helpers.resolveTurnTotal(3), EXACT_TOTAL);
check('the resolver declines an unknown turn', helpers.resolveTurnTotal(99), undefined);

// A collapsed turn tail can be absent from the location index; the documented
// materialized-node reader must still find it.
const viaValues = {
  locations: { getTurn: () => [] },
  nodes: {
    get: () => undefined,
    values: () => [{ kind: 'turn-tail', data: { turn: 6, tokenUsage: { totalTokens: 12345678 } } }],
  },
  legacy: { nodes: [], turnEnds: new Map() },
};
rememberChat(viaValues);
check('the resolver falls back to the materialized nodes', helpers.resolveTurnTotal(6), 12345678);
rememberChat(chatSnapshot({ 3: EXACT_TOTAL }));

const UPGRADED = turnTailChip(3, '用量 25.7M tok');
rememberChat(undefined);
const compactFirst = rewriteAndRead(UPGRADED);
rememberChat(chatSnapshot({ 3: EXACT_TOTAL }));
const exactAfter = rewriteAndRead(UPGRADED);
check(
  'an exact total upgrades a chip already written from compact text',
  `${compactFirst} -> ${exactAfter}`,
  '用量 2570.0万 tok -> 用量 2568.2万 tok',
);

// The chip's own 万 reading must not turn it into a dialog number on a later
// pass: the entry is classified before the dialog marker, so every rescan
// re-reads the exact total instead of applying the compact conversion again.
rememberChat(chatSnapshot({ 3: EXACT_TOTAL }));
const rescannedChip = turnTailChip(3, '用量 25.7M tok');
const firstRescan = rewriteAndRead(rescannedChip);
const secondRescan = rewriteAndRead(rescannedChip);
const thirdRescan = rewriteAndRead(rescannedChip);
check(
  'a rescan keeps the exact chip reading',
  `${firstRescan} -> ${secondRescan} -> ${thirdRescan}`,
  '用量 2568.2万 tok -> 用量 2568.2万 tok -> 用量 2568.2万 tok',
);

// Browsers hand back a CSSKeywordValue, not the keyword string. Comparing the
// object to 'normal' accepted every element; the guard must compare its text.
check(
  'a non-tabular keyword style is not a reading',
  rewriteAndRead(keywordActionReading('normal', '1.2M tok')),
  '1.2M tok',
);
check(
  'a tabular keyword style is still a reading',
  rewriteAndRead(keywordActionReading('tabular-nums', '1.2M tok')),
  '120.0万 tok',
);

rememberChat(chatSnapshot({}));
check(
  'without snapshot data the chip falls back to the shipped text',
  rewriteAndRead(turnTailChip(5, '用量 25.7M tok')),
  '用量 2570.0万 tok',
);

rememberChat(chatSnapshot({ 7: 8192 }));
check(
  'a small exact total matches the dialog row form',
  rewriteAndRead(turnTailChip(7, '用量 8.2K tok')),
  '用量 8,192 tok',
);

check('the exact renderer groups below ten thousand', helpers.chineseExactCount(8192), '8,192');
check('the exact renderer reads 万 above ten thousand', helpers.chineseExactCount(EXACT_TOTAL), '2568.2万');
check('the exact renderer keeps a zero decimal', helpers.chineseExactCount(12000000), '1200.0万');

// ── The composer session pill must show its dialog's exact total ─────────────

const SESSION_USAGE = {
  uncachedInputTokens: 2891,
  cacheReadTokens: 2410000,
  cacheWriteTokens: 0,
  outputTokens: 5434,
};
rememberSessionUsage(SESSION_USAGE);
check('the session total folds the four projection buckets', helpers.sessionTokenTotal(SESSION_USAGE), 2418325);
check(
  'the composer usage pill uses the projected total',
  rewriteAndRead(composerUsagePill('2.4M tok')),
  '241.8万 tok',
);
check(
  'the composer activity pill keeps its rate',
  rewriteAndRead(composerActivityPill('1.2K tok/s')),
  '1.2K tok/s',
);
rememberSessionUsage(undefined);
check(
  'without the projection the usage pill keeps its compact reading',
  rewriteAndRead(composerUsagePill('2.4M tok')),
  '240.0万 tok',
);

const upgradedPill = composerUsagePill('2.4M tok');
const compactPill = rewriteAndRead(upgradedPill);
rememberSessionUsage(SESSION_USAGE);
const exactPill = rewriteAndRead(upgradedPill);
check(
  'a later projection upgrades the usage pill written from compact text',
  `${compactPill} -> ${exactPill}`,
  '240.0万 tok -> 241.8万 tok',
);
rememberSessionUsage(undefined);

// ── Content rendered before the observer existed must still be converted ─────
rememberChat(chatSnapshot({ 9: EXACT_TOTAL }));
rememberSessionUsage(SESSION_USAGE);
const pillBefore = composerPill('16.6M tok');
const sessionBefore = composerUsagePill('2.4M tok');
const chipBefore = turnTailChip(9, '用量 25.7M tok');
const plainBefore = proseParagraph('1.2M tok');
stubSurfaces([pillBefore, sessionBefore, chipBefore, plainBefore]);
helpers.rescanSurfaces();
check(
  'the page-load pass converts a pill rendered before the observer',
  textNodesOf(pillBefore).map((node) => node.nodeValue).join(''),
  '1660.0万 tok',
);
check(
  'the page-load pass resolves the usage pill through the projection',
  textNodesOf(sessionBefore).map((node) => node.nodeValue).join(''),
  '241.8万 tok',
);
check(
  'the page-load pass resolves the chip through the snapshot',
  textNodesOf(chipBefore).map((node) => node.nodeValue).join(''),
  '用量 2568.2万 tok',
);
check(
  'the page-load pass still leaves prose alone',
  textNodesOf(plainBefore).map((node) => node.nodeValue).join(''),
  '1.2M tok',
);
stubSurfaces([]);
rememberSessionUsage(undefined);

console.log(failed === 0 ? 'ALL DOM CASES PASS' : `${failed} DOM CASES FAILED`);
process.exitCode = failed === 0 ? 0 : 1;
