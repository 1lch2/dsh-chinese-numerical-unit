/**
 * Chinese numerical units for DeepSeek Harness token usage.
 *
 * The Web UI renders every token count through shipped locale dictionaries and
 * private formatters inside `@deepseek-ai/dsh-client-ui-chat` and
 * `@deepseek-ai/dsh-client-ui-conversation`. Those dictionaries are not
 * overridable — the Client locale service treats a second `register` for an
 * existing `(namespace, locale)` pair as an error — and the formatters are not
 * exported, so a plugin cannot substitute the numbering rule at the source.
 * This plugin therefore rewrites the rendered text of the token usage surfaces
 * only, and leaves every other number in the page untouched:
 *
 *   - every count is read in its largest unit with one decimal place
 *     (`123,456,789 tok` becomes `1.2亿 tok`, `12.3K tok` becomes `1.2万 tok`)
 *   - a count below 10,000 has no myriad part and keeps the shipped rendering
 *
 * Three surfaces are recognized and nothing else is:
 *   1. text carrying its own ` tok` unit inside an element marked
 *      `data-composer-stat`;
 *   2. a token accounting dialog: `[data-turn-usage-details]`,
 *      `[data-session-stats-usage]`, `[data-session-stats-details]`, or a
 *      tooltip panel whose heading carries the token usage title;
 *   3. a bare compact reading such as one turn actions row renders with no test
 *      hook around it — accepted only at the start of a text node.
 *
 * Every rewrite is recorded and undone when the plugin unloads, so removing or
 * disabling the bundle restores the shipped rendering.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-chinese-numerical-unit',
  factory(require) {
    const React = require('react');

    /** Native Chinese myriad units, largest first. */
    const MYRIAD_UNITS = [
      [1e12, '兆'],
      [1e8, '亿'],
      [1e4, '万'],
    ];

    /**
     * Shipped digits are plain decimal, so no locale-specific parsing is
     * needed. Each reading excludes a `/` so a `tok/s` rate is never a count,
     * and the compact form refuses a digit, dot, letter or Han character on its
     * left, so it cannot start inside a word or a path.
     */
    const EXACT_READING = /(\d{1,3}(?:,\d{3})+|\d+)(\s*tok)(?![A-Za-z0-9/])/;
    /**
     * The compact form refuses a digit, dot, letter or Han character on its
     * left, so it cannot start inside a word or a path. Its terminator is
     * ordered so a ` tok` reading is tried before the bare end of a word, which
     * is what keeps a `tok/s` rate from matching as a count.
     */
    const COMPACT_READING = /(?<![\w.\u4e00-\u9fff-])(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?([KMB])(?!(?:\s*tok)?[\w./\u4e00-\u9fff-])/;
    /** A bare reading must also end at a boundary, so a hyphenated compound is not a count. */
    const BARE_READING = /(?<![\w.\u4e00-\u9fff-])(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?([KMB])(?!(?:\s*tok)?[\w./\u4e00-\u9fff-])/;
    const PANEL_NUMBER = /(~?(?:\d{1,3}(?:,\d{3})+|\d+))/g;
    const PANEL_COMPACT = /(~?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?)([KMB])(?![A-Za-z0-9])/g;
    const PANEL_MARKER = /(亿|万|兆)/;

    /** Accounting dialogs own their `tok`-labelled numbers; these attributes are stable renderer hooks. */
    const PANEL_SELECTOR = '[data-turn-usage-details],[data-session-stats-usage],[data-session-stats-details]';
    /**
     * How far up from a dialog row to look for the dialog itself. A tooltip panel
     * carrying the marker is an ancestor of the dock entry rather than of the
     * portaled dialog, so a few levels are needed to reach it.
     */
    const PANEL_ANCESTOR_LIMIT = 4;

    /** One shared observer serves the page; the host component below owns its lifetime. */
    let observer = null;
    /** Writes to undo on teardown, so unloading the plugin restores the shipped text. */
    const rewrittenText = new Map();

    /**
     * Render a non-negative token count with Chinese myriad grouping and one
     * decimal place.
     *
     * A count below 10,000 has no myriad part and is left exactly as the shipped
     * renderer produced it. A larger count is read in the largest unit it
     * reaches — 兆, 亿, then 万 — as a single number with one decimal place, so
     * `1234567` becomes `123.5万` and `123456789` becomes `1.2亿`. A reading that
     * rounds up to a whole 10,000 of its unit is renamed by the next unit
     * (`99999999` is `1亿`, not `10000万`), and a reading that rounds to a whole
     * unit drops the decimal (`12000000` is `1200万`).
     * @param value - a finite, non-negative token count.
     * @returns the grouped reading, or null when the shipped text should stand.
     */
    function chineseUnitDigits(value) {
      if (!(value >= 1e4)) return null;
      let index = MYRIAD_UNITS.length - 1;
      for (let candidate = 0; candidate < MYRIAD_UNITS.length; candidate += 1) {
        if (value >= MYRIAD_UNITS[candidate][0]) {
          index = candidate;
          break;
        }
      }
      let reading = Math.round((value / MYRIAD_UNITS[index][0]) * 10) / 10;
      if (reading >= 1e4 && index > 0) {
        index -= 1;
        reading = Math.round((value / MYRIAD_UNITS[index][0]) * 10) / 10;
      }
      return String(reading) + MYRIAD_UNITS[index][1];
    }

    /**
     * Rewrite the token reading of one text value.
     *
     * The exact grouped form is tried first because it holds every digit the
     * renderer had; a compact `K`/`M`/`B` reading is the fallback for a trigger
     * that never had an exact value to show.
     * @param text - the rendered text of a token surface.
     * @returns the rewritten text, or null when no token number changes it.
     */
    function chineseTokenText(text) {
      const exact = EXACT_READING.exec(text);
      if (exact !== null) {
        const converted = chineseUnitDigits(Number(exact[1].replace(/,/g, '')));
        if (converted !== null) return `${text.slice(0, exact.index)}${converted}${exact[2]}${text.slice(exact.index + exact[0].length)}`;
      }
      return chineseCompactReading(text);
    }

    /**
     * Rewrite a compact reading, with or without the `tok` suffix.
     * @param text - candidate text holding one compact reading.
     * @returns the rewritten text, or null when no reading changes it.
     */
    function chineseCompactReading(text) {
      const compact = COMPACT_READING.exec(text);
      if (compact === null) return null;
      const digits = `${compact[1].replace(/,/g, '')}${compact[2] === undefined ? '' : `.${compact[2]}`}`;
      const scale = compact[3] === 'K' ? 1e3 : compact[3] === 'M' ? 1e6 : 1e9;
      const converted = chineseUnitDigits(Number(digits) * scale);
      if (converted === null) return null;
      // The reading's own terminator (` tok`) stays in the text and is not
      // rewritten, so the suffix is deliberately not part of the replacement.
      return `${text.slice(0, compact.index)}${converted}${text.slice(compact.index + compact[0].length)}`;
    }

    /**
     * Rewrite a bare compact reading that carries no unit of its own.
     * @param text - candidate text holding one compact reading.
     * @returns the rewritten text, or null when no reading changes it.
     */
    function chineseBareReading(text) {
      const compact = BARE_READING.exec(text);
      if (compact === null) return null;
      const digits = `${compact[1].replace(/,/g, '')}${compact[2] === undefined ? '' : `.${compact[2]}`}`;
      const scale = compact[3] === 'K' ? 1e3 : compact[3] === 'M' ? 1e6 : 1e9;
      const converted = chineseUnitDigits(Number(digits) * scale);
      if (converted === null) return null;
      return `${text.slice(0, compact.index)}${converted}${text.slice(compact.index + compact[0].length)}`;
    }

    /**
     * Rewrite one dialog row value, whose own text does not repeat the unit.
     * @param text - the rendered text of one row or heading value.
     * @returns the rewritten text, or null when nothing changes.
     */
    function chinesePanelNumber(text) {
      let changed = false;
      const grouped = text.replace(PANEL_NUMBER, (whole, digits) => {
        const marker = digits.startsWith('~') ? '~' : '';
        const converted = chineseUnitDigits(Number(digits.slice(marker.length).replace(/,/g, '')));
        if (converted === null) return whole;
        changed = true;
        return marker + converted;
      });
      if (changed) return grouped;
      const scaled = grouped.replace(PANEL_COMPACT, (whole, mantissa, magnitude) => {
        const marker = mantissa.startsWith('~') ? '~' : '';
        const scale = magnitude === 'K' ? 1e3 : magnitude === 'M' ? 1e6 : 1e9;
        const converted = chineseUnitDigits(Number(mantissa.slice(marker.length).replace(/,/g, '')) * scale);
        if (converted === null) return whole;
        changed = true;
        return marker + converted;
      });
      return changed ? scaled : null;
    }

    /**
     * Rewrite one text node through the rule that owns its kind of surface.
     *
     * The bare-reading rule requires the node to hold one reading and nothing
     * else, optionally with its own ` tok` unit. That is what keeps a document
     * line such as `123,456,789 tok   ->   1.2亿 tok` — two figures and an
     * arrow in one text node — out of reach, alongside the content-island check
     * above it.
     * @param text - the text node's rendered value.
     * @param surface - the accepted surface kind.
     * @returns the rewritten text, or null when nothing changes.
     */
    function chineseTextNode(text, surface) {
      if (surface === 'exact') return chinesePanelNumber(text);
      if (surface === 'unit') return chineseTokenText(text);
      const trimmed = text.trim();
      const bare = BARE_READING.exec(trimmed);
      if (bare === null) return null;
      const rest = trimmed.slice(bare[0].length);
      if (rest !== '' && rest !== 'tok' && rest !== ' tok') return null;
      return chineseBareReading(trimmed);
    }

    /**
     * Find the token surface owning one text node.
     * @param node - the text node being considered.
     * @returns the accepted surface kind, or null to leave the text alone.
     */
    function tokenSurface(node) {
      const own = node.parentElement;
      if (own === null) return null;
      if (isContentIsland(own)) return null;
      if (own.closest('[data-composer-stat]') !== null) return 'unit';
      let element = own;
      let hops = 0;
      while (element !== null && hops < PANEL_ANCESTOR_LIMIT) {
        if (element.matches(PANEL_SELECTOR)) return 'exact';
        element = element.parentElement;
        hops += 1;
      }
      element = own;
      hops = 0;
      while (element !== null && hops < PANEL_ANCESTOR_LIMIT) {
        if (PANEL_MARKER.test(element.textContent ?? '')) return 'exact';
        element = element.parentElement;
        hops += 1;
      }
      // Below the turn actions, a usage summary may render a compact reading
      // with no test hook around it. It is accepted only inside a button, and
      // only when an element on the way to that button really styles its figures
      // as tabular. The computed value is `normal` — not `undefined` — for
      // ordinary text, so testing against `undefined` alone would claim every
      // paragraph, and the styled node is the innermost span rather than the
      // button that `closest` returns.
      const actions = own.closest('[data-chinese-numerical-unit],button');
      if (actions === null) return null;
      for (let style = own; ; style = style.parentElement) {
        if (style.computedStyleMap !== undefined) {
          const figures = style.computedStyleMap().get('font-variant-numeric');
          if (figures !== undefined && figures !== 'normal') return 'reading';
        }
        if (style === actions || style.parentElement === null) return null;
      }
    }

    /**
     * Whether an element belongs to content the plugin must never rewrite.
     *
     * Documents and code are text the user is reading rather than a figure the
     * Harness computed: the sidebar's Markdown preview, any `<pre>` or `<code>`
     * island (chat code blocks, text documents), and their ancestors inside the
     * preview tree look exactly like a token reading to the bare-reading rule.
     * @param element - an element on the candidate node's ancestor chain.
     * @returns true when the element is inside such a content island.
     */
    function isContentIsland(element) {
      return element.closest('pre,code,[data-document-markdown]') !== null;
    }

    /**
     * Rewrite one text node in place and remember how to restore it.
     * @param node - the candidate text node.
     */
    function rewriteTextNode(node) {
      const current = node.nodeValue;
      if (current === null) return;
      const recorded = rewrittenText.get(node);
      if (recorded !== undefined && recorded.original === current) return;
      const surface = tokenSurface(node);
      if (surface === null) return;
      const rewritten = chineseTextNode(current, surface);
      if (rewritten === null || rewritten === current) return;
      node.nodeValue = rewritten;
      rewrittenText.set(node, {
        original: recorded === undefined ? current : recorded.original,
        applied: rewritten,
      });
    }

    /**
     * Walk the added part of one subtree. Constructor markup arrives as elements,
     * so text-node rewriting runs either on the node itself or through a walk.
     * @param root - the added node.
     */
    function rewriteSubtree(root) {
      if (root.nodeType === 3) {
        rewriteTextNode(root);
        return;
      }
      if (root.nodeType !== 1) return;
      const text = root.textContent;
      if (text === null || text === '') return;
      // Cheap pre-filter for anything a token reading can look like: grouped
      // digits, a unit suffix, or a compact reading's dot or magnitude letter.
      if (!/[,.KMB]|\stok/.test(text)) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) rewriteTextNode(node);
    }

    /** Page-level watcher, installed while the composer island is mounted. */
    function handleMutations(records) {
      for (const record of records) {
        if (record.type === 'characterData') {
          const text = record.target.nodeValue;
          if (text !== null && text !== '') rewriteTextNode(record.target);
          continue;
        }
        for (const added of record.addedNodes) rewriteSubtree(added);
      }
    }

    /** Undo every recorded rewrite; called once on teardown. */
    function restoreRewrittenText() {
      for (const [node, record] of rewrittenText) {
        if (node.nodeValue === record.applied) node.nodeValue = record.original;
      }
      rewrittenText.clear();
    }

    /**
     * Composer dock entry that owns the page-level watcher.
     *
     * The dock is mounted per session and torn down when the session closes, so
     * its effect gives the observer and the restore set an exact lifetime. A
     * development double-invoke re-runs this effect without unmounting the
     * entry for good, so an observer that is already watching is kept instead of
     * being disconnected and rebuilt.
     * @returns the hidden marker element.
     */
    function UnitWatcher() {
      React.useEffect(function install() {
        if (observer !== null) return function keep() {};
        const watcher = new MutationObserver(handleMutations);
        observer = watcher;
        watcher.observe(document.body, { subtree: true, childList: true, characterData: true });
        return function remove() {
          if (observer !== watcher) return;
          watcher.disconnect();
          observer = null;
          restoreRewrittenText();
        };
      }, []);
      return React.createElement('span', {
        hidden: true,
        'data-chinese-numerical-unit': '',
        style: { display: 'none' },
      });
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'chinese-numerical-unit',
          order: 90,
        }, UnitWatcher));
      },
    };
  },
});
