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
    textContent: text ?? '',
    numericStyle: 'normal',
  };
  for (const child of children ?? []) {
    child.parentElement = name === '#text' ? null : node;
    node.childNodes.push(child);
    if (child.nodeType === 3) node.textContent += child.nodeValue;
    else node.textContent += child.textContent;
  }
  node.getAttribute = (key) => (node.attributes.includes(key) ? '' : null);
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
  createTreeWalker(root) {
    const nodes = textNodesOf(root);
    let index = 0;
    return { nextNode: () => (index < nodes.length ? nodes[index++] : null) };
  },
};

const sandbox = { document: fakeDocument, NodeFilter: { SHOW_TEXT: 4 } };
const { rewriteSubtree } = new Function(
  'document',
  'NodeFilter',
  `${source.slice(start, end)}
   return { rewriteSubtree };`,
)(sandbox.document, sandbox.NodeFilter);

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

/** A button whose text has no tabular figure styling: a control, not a reading. */
function plainButton(line) {
  return build('div', null, [], [build('button', null, [], [build('#text', line)])]);
}

/** The composer usage pill, marked by its renderer hook. */
function composerPill(line) {
  return build('div', null, ['data-composer-stat'], [build('span', null, [], [build('#text', line)])]);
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
  ['a labelled line in one node is left alone', proseParagraph('用量 1.2M tok'), '用量 1.2M tok'],
  ['plain text inside a button is left alone', plainButton('1.2M tok'), '1.2M tok'],
  ['the turn actions reading still converts', turnActionReading('1.2M tok'), '120万 tok'],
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

console.log(failed === 0 ? 'ALL DOM CASES PASS' : `${failed} DOM CASES FAILED`);
process.exitCode = failed === 0 ? 0 : 1;
