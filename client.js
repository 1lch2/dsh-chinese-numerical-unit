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
 *     by default; the Settings row chooses 0 to 3 decimal places instead
 *   - a count below 10,000 has no myriad part and keeps the shipped rendering
 *
 * Three surfaces are recognized and nothing else is:
 *   1. text carrying its own ` tok` unit inside an element marked
 *      `data-composer-stat`;
 *   2. a token accounting dialog: `[data-turn-usage-details]`,
 *      `[data-session-stats-usage]`, `[data-session-stats-details]`, or a
 *      tooltip panel whose heading carries the token usage title;
 *   3. a turn actions pill, which has no test hook around it and renders its own
 *      label in front of the figure (`用量 16.6M tok`). It is accepted only
 *      inside a button whose figures are styled tabular, and only when a short
 *      figure-free label precedes the reading.
 *
 * The actions pill shows the exact per-turn total, not the compact text it is
 * given: dsh rounds that text before rendering it (`25,682,000` arrives as
 * `25.7M`), so the plugin reads `TurnTailChatData.tokenUsage.totalTokens` from
 * the same Chat snapshot the expanded dialog uses. It therefore agrees with the
 * dialog instead of showing a second, differently-rounded figure. When the
 * snapshot has no accounting for the turn, the pill keeps its converted compact
 * text.
 *
 * The composer's session usage pill is aligned the same way. Its dialog prints
 * the exact total from the `tokenUsage` projection while the pill itself is
 * handed only the compact text, so the plugin reads that projection through the
 * dock slot's documented `useProjection` seat and shows the dialog's number.
 *
 * Documents and code are never a surface: text inside `pre`, `code`, or the
 * sidebar's Markdown preview (`[data-document-markdown]`) is content the user is
 * reading, and a line such as `123,456,789 tok -> 1.2亿 tok` would otherwise
 * read exactly like a token figure.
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

    /** Decimal places used when the browser stores no choice. */
    const DEFAULT_FRACTION_DIGITS = 1;
    /** Highest decimal count the settings slider offers. */
    const MAX_FRACTION_DIGITS = 3;
    /** Browser-local storage key holding the chosen decimal places. */
    const FRACTION_DIGITS_KEY = 'dsh-chinese-numerical-unit:fractionDigits';

    /** Decimal places the readings currently keep; the settings row owns it. */
    let fractionDigits = DEFAULT_FRACTION_DIGITS;

    /**
     * Read the persisted decimal count.
     * @returns the stored 0..3 count, or null when absent or unreadable.
     */
    function storedFractionDigits() {
      try {
        if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(FRACTION_DIGITS_KEY);
        if (raw === null) return null;
        const digits = Number(raw);
        return Number.isInteger(digits) && digits >= 0 && digits <= MAX_FRACTION_DIGITS ? digits : null;
      } catch (_unavailable) {
        return null;
      }
    }

    /**
     * Persist one decimal count; blocked storage only costs the choice after a
     * reload and never breaks the live update.
     * @param digits - the count now in force.
     */
    function storeFractionDigits(digits) {
      try {
        if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
        localStorage.setItem(FRACTION_DIGITS_KEY, String(digits));
      } catch (_unavailable) {
        // Private mode or a full quota: the choice still applies this session.
      }
    }

    /**
     * Choose how many decimal places every reading keeps.
     *
     * The live page keeps its applied readings, so the pass re-derives each one
     * from the shipped text: a precision change is visible without a reload.
     * @param value - requested places, clamped to the offered 0..3 range.
     * @param persist - false skips the localStorage write.
     * @returns the count now in force.
     */
    function setFractionDigits(value, persist) {
      const requested = Number(value);
      fractionDigits = Number.isFinite(requested)
        ? Math.min(MAX_FRACTION_DIGITS, Math.max(0, Math.round(requested)))
        : DEFAULT_FRACTION_DIGITS;
      if (persist !== false) storeFractionDigits(fractionDigits);
      if (typeof rescanSurfaces === 'function') rescanSurfaces();
      return fractionDigits;
    }

    {
      const stored = storedFractionDigits();
      if (stored !== null) fractionDigits = stored;
    }

    /**
     * Shipped digits are plain decimal, so no locale-specific parsing is
     * needed. Each reading excludes a `/` so a `tok/s` rate is never a count.
     * The left boundary is checked by {@link startsReading} rather than by a
     * lookbehind: the same patterns are searched from an offset when a reading
     * follows a label, and a lookbehind would reject the label's own last
     * character.
     */
    const EXACT_READING = /(\d{1,3}(?:,\d{3})+|\d+)(\s*tok)(?![A-Za-z0-9/])/;
    const COMPACT_READING = /(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?([KMB])(?!(?:\s*tok)?[\w./\u4e00-\u9fff-])/;
    /** A bare reading must also end at a boundary, so a hyphenated compound is not a count. */
    const BARE_READING = /(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?([KMB])(?!(?:\s*tok)?[\w./\u4e00-\u9fff-])/;
    const PANEL_NUMBER = /(~?(?:\d{1,3}(?:,\d{3})+|\d+))/g;
    const PANEL_COMPACT = /(~?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?)([KMB])(?![A-Za-z0-9])/g;
    const PANEL_MARKER = /(亿|万|兆)/;
    /**
     * A reading may not start inside a Latin word, a number, or a path. Han
     * characters are deliberately allowed on the left: the shipped turn usage
     * action renders `用量 16.6M tok` with no separator between the label and
     * the figure, so a Chinese label must not disqualify it.
     */
    const READING_LEFT_BOUNDARY = /[0-9A-Za-z_.\\/-]/;
    /**
     * Longest label allowed before a reading in an action button. The shipped
     * turn usage action renders `用量 {total}` in one text node, so a short
     * localized label must not disqualify the figure; a longer or figure-bearing
     * prefix is content rather than a label.
     */
    const LABEL_LIMIT = 8;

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
     * Latest `ChatSnapshot`, captured by the watcher's selector.
     *
     * It is the same data the shipped turn-usage dialog reads: each turn-tail
     * node carries `data.tokenUsage.totalTokens` as an exact count, while the
     * action entry beside it only receives the compact rendering dsh rounds
     * first (`25,682,000` arrives as `25.7M`). Reading the snapshot is what lets
     * the entry and its dialog agree.
     */
    let latestChat = null;

    /**
     * Remember the current Chat snapshot for the rewrite pass.
     * @param snapshot - the value the `useChat` selector receives.
     */
    function rememberChat(snapshot) {
      latestChat = snapshot;
    }

    /**
     * Resolve one turn's exact token total from the Chat snapshot.
     *
     * The turn-tail node is the dialog's own source (`TurnTailChatData.tokenUsage`),
     * so resolving through it keeps the entry and the dialog on one number.
     * @param turn - the turn number rendered beside the entry.
     * @returns the exact total, or undefined when the snapshot does not carry it.
     */
    function resolveTurnTotal(turn) {
      const snapshot = latestChat;
      if (snapshot === null || snapshot === undefined) return undefined;
      const nodes = snapshot.nodes;
      const locations = snapshot.locations;
      const keys = locations !== undefined && typeof locations.getTurn === 'function' ? locations.getTurn(turn) : [];
      for (const key of Array.isArray(keys) ? keys : []) {
        const node = nodes !== undefined && typeof nodes.get === 'function' ? nodes.get(key) : undefined;
        if (node !== undefined && node.kind === 'turn-tail') {
          const total = readTurnTotal(node.data);
          if (total !== undefined) return total;
        }
      }
      // The materialized-node reader is the documented second way in; the
      // location index may not list a collapsed turn-tail.
      if (nodes !== undefined && typeof nodes.values === 'function') {
        for (const node of nodes.values()) {
          if (node === undefined || node.kind !== 'turn-tail') continue;
          if (node.data === undefined || node.data.turn !== turn) continue;
          const total = readTurnTotal(node.data);
          if (total !== undefined) return total;
        }
      }
      // The compatibility slice carries flat nodes; check it too so a snapshot
      // shape change degrades to a fallback instead of a wrong number.
      const flat = snapshot.legacy !== undefined && Array.isArray(snapshot.legacy.nodes) ? snapshot.legacy.nodes : [];
      for (const node of flat) {
        if (node !== undefined && node.kind === 'turn-tail') {
          const data = node.data;
          if (data !== undefined && data.turn !== turn) continue;
          const total = readTurnTotal(data ?? node);
          if (total !== undefined) return total;
        }
      }
      return undefined;
    }

    /**
     * Read the exact total out of one turn-tail payload.
     * @param data - a `TurnTailChatData`-shaped value.
     * @returns the finite total, or undefined.
     */
    function readTurnTotal(data) {
      if (data === null || data === undefined) return undefined;
      const usage = data.tokenUsage;
      if (usage === null || usage === undefined) return undefined;
      const total = usage.totalTokens;
      return typeof total === 'number' && Number.isFinite(total) ? total : undefined;
    }

    /**
     * Latest exact session total, mirrored from the `tokenUsage` projection the
     * composer usage pill and its dialog both read.
     */
    let latestSessionTotal;

    /**
     * Fold the four disjoint session buckets into the total the usage pill's
     * dialog prints. The shipped dialog sums billed prompt plus output, and the
     * four projection buckets are those components.
     * @param usage - the `tokenUsage` projection value, when available.
     * @returns the exact session total, or undefined outside the contract.
     */
    function sessionTokenTotal(usage) {
      if (usage === null || usage === undefined) return undefined;
      const buckets = [usage.uncachedInputTokens, usage.cacheReadTokens, usage.cacheWriteTokens, usage.outputTokens];
      let total = 0;
      for (const bucket of buckets) {
        if (typeof bucket !== 'number' || !Number.isFinite(bucket) || bucket < 0) return undefined;
        total += bucket;
      }
      return Number.isFinite(total) ? total : undefined;
    }

    /**
     * Remember the exact session total for the rewrite pass.
     * @param usage - the value the `useProjection` seat receives for `tokenUsage`.
     */
    function rememberSessionUsage(usage) {
      latestSessionTotal = sessionTokenTotal(usage);
    }

    /**
     * Exact rendering of one turn's total, in the same form as the dialog row.
     * @param value - an exact, finite token count.
     * @returns the grouped digits, or the unit reading at 万 and above.
     */
    function chineseExactCount(value) {
      const unit = chineseUnitDigits(value);
      return unit !== null ? unit : String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    /**
     * Render a non-negative token count with Chinese myriad grouping, keeping
     * the configured number of decimal places (one by default).
     *
     * A count below 10,000 has no myriad part and is left exactly as the shipped
     * renderer produced it. A larger count is read in the largest unit it
     * reaches — 兆, 亿, then 万 — so `1234567` becomes `123.5万` and `123456789`
     * becomes `1.2亿` at the default precision. The configured decimal count is
     * always emitted, even when zero (`12000000` is `1200.0万` at one place,
     * `1200万` at none), because the same total arrives here in both an exact
     * and a compact shipped form and a per-value decision to drop the `.0` made
     * the two forms disagree.
     * @param value - a finite, non-negative token count.
     * @returns the grouped reading, or null when the shipped text should stand.
     */
    function chineseUnitDigits(value) {
      if (!(value >= 1e4)) return null;
      const scale = 10 ** fractionDigits;
      let index = MYRIAD_UNITS.length - 1;
      for (let candidate = 0; candidate < MYRIAD_UNITS.length; candidate += 1) {
        if (value >= MYRIAD_UNITS[candidate][0]) {
          index = candidate;
          break;
        }
      }
      let reading = Math.round((value / MYRIAD_UNITS[index][0]) * scale) / scale;
      // A reading that rounds up to a whole 10,000 of its unit belongs to the
      // next unit: `99999999` is `1.0亿`, never `10000.0万`.
      if (reading >= 1e4 && index > 0) {
        index -= 1;
        reading = Math.round((value / MYRIAD_UNITS[index][0]) * scale) / scale;
      }
      return reading.toFixed(fractionDigits) + MYRIAD_UNITS[index][1];
    }

    /**
     * Rewrite the token reading of one text value.
     *
     * The exact grouped form is tried first because it holds every digit the
     * renderer had; a compact `K`/`M`/`B` reading is the fallback for a trigger
     * that never had an exact value to show.
     * @param text - the rendered text of a token surface.
     * @param at - index to search from; a labelled action passes 0 so a prefix
     * cannot hide a reading from the pattern's own left boundary.
     * @returns the rewritten text, or null when no token number changes it.
     */
    function chineseTokenText(text, at) {
      const from = at ?? 0;
      const exact = EXACT_READING.exec(text.slice(from));
      if (exact !== null && startsReading(text, exact.index + from)) {
        const index = exact.index + from;
        const converted = chineseUnitDigits(Number(exact[1].replace(/,/g, '')));
        if (converted !== null) return `${text.slice(0, index)}${converted}${exact[2]}${text.slice(index + exact[0].length)}`;
      }
      return chineseCompactReading(text, from);
    }

    /**
     * Whether a match at an index really starts a reading.
     * @param text - the text being searched.
     * @param index - the match's start index.
     * @returns true at the start of the text or after a non-word character.
     */
    function startsReading(text, index) {
      return index === 0 || !READING_LEFT_BOUNDARY.test(text[index - 1]);
    }

    /**
     * Rewrite a compact reading, with or without the `tok` suffix.
     * @param text - candidate text holding one compact reading.
     * @param at - index to search from, for a value with a label in front.
     * @returns the rewritten text, or null when no reading changes it.
     */
    function chineseCompactReading(text, at) {
      const compact = COMPACT_READING.exec(text.slice(at ?? 0));
      if (compact === null) return null;
      const index = compact.index + (at ?? 0);
      if (!startsReading(text, index)) return null;
      const digits = `${compact[1].replace(/,/g, '')}${compact[2] === undefined ? '' : `.${compact[2]}`}`;
      const scale = compact[3] === 'K' ? 1e3 : compact[3] === 'M' ? 1e6 : 1e9;
      const converted = chineseUnitDigits(Number(digits) * scale);
      if (converted === null) return null;
      // The reading's own terminator (` tok`) stays in the text and is not
      // rewritten, so the suffix is deliberately not part of the replacement.
      return `${text.slice(0, index)}${converted}${text.slice(index + compact[0].length)}`;
    }

    /**
     * Rewrite a bare compact reading that carries no unit of its own.
     * @param text - candidate text holding one compact reading.
     * @returns the rewritten text, or null when no reading changes it.
     */
    function chineseBareReading(text) {
      const compact = BARE_READING.exec(text);
      if (compact === null || !startsReading(text, compact.index)) return null;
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
     * Rewrite the reading of a turn usage action, which renders its own label in
     * front of the figure: `用量 16.6M tok`.
     *
     * The ` tok` unit is required here: it is what separates a labelled figure
     * from prose that merely starts with a number, and every shipped usage action
     * renders it. Only a short label may precede the reading, and reaching this
     * rule at all already requires the tabular and button containment checks in
     * `tokenSurface`.
     *
     * When the turn's exact total is known it wins over the shipped compact
     * text, so this entry shows the same number as its expanded dialog.
     * @param text - the text node's rendered value.
     * @param exactTotal - the turn's exact token total, when the snapshot has it.
     * @returns the rewritten text, or null when no reading qualifies.
     */
    function chineseLabelledReading(text, exactTotal) {
      const trimmed = text.trim();
      if (!trimmed.endsWith(' tok')) return null;
      const label = trimmed.slice(0, labelLength(trimmed));
      if (!isShortLabel(label)) return null;
      if (exactTotal !== undefined) return `${label}${chineseExactCount(exactTotal)} tok`;
      return chineseTokenText(trimmed, 0);
    }

    /**
     * Rewrite the composer usage pill's reading.
     *
     * The pill is handed the compact session text (`2.4M tok`) while its dialog
     * prints the exact total from the same projection, so the exact total wins
     * when the projection has it. Only a bare reading that carries the pill's
     * own unit is replaced; any other text keeps the numbered-text rule.
     * @param text - the text node's rendered value.
     * @param exactTotal - the session's exact total, when the projection has it.
     * @returns the rewritten text, or null when no reading qualifies.
     */
    function chineseSessionReading(text, exactTotal) {
      if (exactTotal === undefined) return chineseTokenText(text);
      const trimmed = text.trim();
      const bare = BARE_READING.exec(trimmed);
      if (bare === null || bare.index !== 0) return chineseTokenText(text);
      const rest = trimmed.slice(bare[0].length);
      if (rest !== '' && rest !== ' tok') return chineseTokenText(text);
      const at = text.indexOf(trimmed);
      return `${text.slice(0, at)}${chineseExactCount(exactTotal)}${text.slice(at + bare[0].length)}`;
    }

    /**
     * Resolve the exact total for the turn that owns one text node.
     * @param node - a text node on a token surface.
     * @returns the exact total, or undefined outside a turn tail or without data.
     */
    function exactTotalFor(node) {
      const own = node.parentElement;
      if (own === null) return undefined;
      const tail = own.closest('[data-turn-tail]');
      if (tail === null) return undefined;
      const turn = Number(tail.getAttribute('data-turn-tail'));
      return Number.isFinite(turn) ? resolveTurnTotal(turn) : undefined;
    }

    /**
     * Length of the label in front of a reading.
     *
     * The label is whatever precedes the figure itself, so this reads the
     * figure's own start and never the ` tok` terminator that follows it.
     * @param text - candidate text, already trimmed.
     * @returns the number of characters before the figure, or the whole text
     * when it holds no reading.
     */
    function labelLength(text) {
      const exact = EXACT_READING.exec(text);
      if (exact !== null && startsReading(text, exact.index)) return exact.index;
      const compact = COMPACT_READING.exec(text);
      if (compact !== null && startsReading(text, compact.index)) return compact.index;
      return text.length;
    }

    /**
     * Whether the text before a reading is a label rather than more content.
     * @param label - the prefix that precedes a reading.
     * @returns true when it is short and carries no figure of its own.
     */
    function isShortLabel(label) {
      return label.length <= LABEL_LIMIT && !/[0-9亿万]/u.test(label);
    }

    /**
     * Rewrite one text node through the rule that owns its kind of surface.
     *
     * The reading rule accepts a node that holds one reading and nothing else,
     * optionally with its own ` tok` unit. A short label prefix is tolerated only
     * through {@link chineseLabelledReading}, and the content-island check in
     * `tokenSurface` is what keeps a document line such as
     * `123,456,789 tok   ->   1.2亿 tok` out of reach in the first place.
     * @param text - the text node's rendered value.
     * @param surface - the accepted surface kind.
     * @param exactTotal - the owning turn's exact total, when known.
     * @returns the rewritten text, or null when nothing changes.
     */
    function chineseTextNode(text, surface, exactTotal) {
      if (surface === 'exact') return chinesePanelNumber(text);
      if (surface === 'unit') return chineseTokenText(text);
      if (surface === 'session') return chineseSessionReading(text, exactTotal);
      const trimmed = text.trim();
      const bare = BARE_READING.exec(trimmed);
      if (bare !== null && bare.index === 0) {
        const rest = trimmed.slice(bare[0].length);
        if (rest === '' || rest === 'tok') return chineseBareReading(trimmed);
        if (rest === ' tok' && exactTotal === undefined) return chineseBareReading(trimmed);
      }
      // Anything else — a label in front, or an exact total that must beat the
      // compact text — goes through the labelled rule.
      return chineseLabelledReading(text, exactTotal);
    }

    /**
     * Whether a text node is the reading of a turn action entry.
     *
     * The entry is accepted only inside a button, and only when an element on
     * the way to that button really styles its figures as tabular. The computed
     * value is `normal` — not `undefined` — for ordinary text, so testing
     * against `undefined` alone would claim every paragraph; the styled node is
     * the innermost span rather than the button that `closest` returns, and the
     * browser reads the keyword back as a CSSKeywordValue whose string is the
     * CSS text.
     * @param own - the text node's parent element.
     * @returns 'reading' when the entry qualifies, else null.
     */
    function actionReading(own) {
      const actions = own.closest('[data-chinese-numerical-unit],button');
      if (actions === null) return null;
      for (let style = own; ; style = style.parentElement) {
        if (style.computedStyleMap !== undefined) {
          const figures = style.computedStyleMap().get('font-variant-numeric');
          if (figures !== undefined && String(figures) !== 'normal') return 'reading';
        }
        if (style === actions || style.parentElement === null) return null;
      }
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
      // The composer's usage pill and its dialog read one projection; the pill
      // receives only the compact rendering, so its reading may use the exact
      // total. Any other dock pill keeps the numbered-text rule.
      const composer = own.closest('[data-composer-stat]');
      if (composer !== null) {
        return composer.getAttribute('data-composer-stat') === 'usage' ? 'session' : 'unit';
      }
      // A completed turn's action entry owns an exact per-turn total, so it is
      // classified before the dialog walks: after one rewrite its own reading
      // carries 万/亿, which would otherwise satisfy the dialog-heading marker
      // below and lock the entry to the compact conversion on every later pass.
      if (own.closest('[data-turn-tail]') !== null) {
        const entry = actionReading(own);
        if (entry !== null) return entry;
      }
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
      return actionReading(own);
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
     *
     * The rule always parses the shipped text, never this plugin's own output:
     * once a value has been rewritten, an exact total arriving later must still
     * be able to upgrade it, and a re-scan must stay idempotent.
     * @param node - the candidate text node.
     */
    function rewriteTextNode(node) {
      const current = node.nodeValue;
      if (current === null) return;
      const recorded = rewrittenText.get(node);
      const shipped = recorded !== undefined && current === recorded.applied ? recorded.original : current;
      const surface = tokenSurface(node);
      if (surface === null) return;
      const exactTotal = surface === 'reading'
        ? exactTotalFor(node)
        : surface === 'session' ? latestSessionTotal : undefined;
      const rewritten = chineseTextNode(shipped, surface, exactTotal);
      if (rewritten === null || rewritten === current) return;
      node.nodeValue = rewritten;
      rewrittenText.set(node, { original: shipped, applied: rewritten });
    }

    /** The renderer hooks that own a token surface, as one selector. */
    const SURFACE_ROOTS = '[data-turn-tail],[data-composer-stat],[data-turn-usage-details],[data-session-stats-usage],[data-session-stats-details]';

    /**
     * Run the pass over one subtree's text nodes.
     * @param root - an element whose subtree is a token surface.
     */
    function rescanTree(root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) rewriteTextNode(node);
    }

    /**
     * Re-run the pass over every rendered token surface.
     *
     * Page load renders the composer pill and the already-ended turns before this
     * plugin's observer exists, and a turn's exact total can be published after
     * its entry was first written from the compact text. Both cases need a pass
     * over what is already on screen, not only over later mutations.
     */
    function rescanSurfaces() {
      if (typeof document === 'undefined' || document.body === null) return;
      if (typeof document.body.querySelectorAll !== 'function') return;
      for (const root of document.body.querySelectorAll(SURFACE_ROOTS)) rescanTree(root);
    }

    /**
     * Selector result for the watcher: remember the snapshot, return a cheap
     * primitive that changes when nodes, ended turns, or the order change.
     * @param snapshot - the Chat snapshot.
     * @returns a comparable signal string.
     */
    function chatSignal(snapshot) {
      rememberChat(snapshot);
      if (snapshot === null || snapshot === undefined) return '';
      const legacy = snapshot.legacy === undefined || snapshot.legacy === null ? {} : snapshot.legacy;
      const nodes = Array.isArray(legacy.nodes) ? legacy.nodes.length : 0;
      const ends = legacy.turnEnds !== undefined && typeof legacy.turnEnds.size === 'number' ? legacy.turnEnds.size : 0;
      const order = Array.isArray(snapshot.order) ? snapshot.order.length : 0;
      return `${nodes}:${ends}:${order}`;
    }

    /** Key of the diagnostic probe installed while the watcher is mounted. */
    const DEBUG_KEY = '__dshChineseUnitDebug';

    /**
     * Install a small read-only probe for troubleshooting.
     *
     * It reports whether the Chat snapshot reached the plugin and which totals
     * were resolved, so a user can confirm the data path from the page console
     * without the plugin exposing anything writable.
     */
    function installDebugProbe() {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      window[DEBUG_KEY] = {
        chat: () => latestChat !== null && latestChat !== undefined,
        session: () => latestSessionTotal,
        digits: () => fractionDigits,
        turns: () => {
          const totals = {};
          const ends = latestChat === null || latestChat === undefined ? undefined : latestChat.legacy;
          const map = ends === undefined ? undefined : ends.turnEnds;
          if (map !== undefined && typeof map.keys === 'function') {
            for (const turn of map.keys()) {
              const total = resolveTurnTotal(turn);
              if (total !== undefined) totals[turn] = total;
            }
          }
          return totals;
        },
        chips: () => [...document.querySelectorAll('[data-turn-tail]')].map((tail) => ({
          turn: tail.getAttribute('data-turn-tail'),
          text: (tail.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        })),
        pills: () => [...document.querySelectorAll('[data-composer-stat]')].map((pill) => (pill.textContent || '').replace(/\s+/g, ' ').trim()),
      };
    }

    /** Remove the diagnostic probe. */
    function removeDebugProbe() {
      if (typeof window === 'undefined') return;
      delete window[DEBUG_KEY];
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

    /** Locale namespace owning this plugin's settings-row copy. */
    const SETTINGS_NS = 'chinese-numerical-unit';
    /** Settings-row copy; locales without an entry fall back to English. */
    const SETTINGS_COPY = {
      zh: {
        'settings.decimals.title': 'Token 用量小数位',
        'settings.decimals.description': '万 / 亿 / 兆 读数保留的位数，改动立即生效。',
        'settings.decimals.sample': '例如 {reading}',
      },
      en: {
        'settings.decimals.title': 'Token decimal places',
        'settings.decimals.description': 'Digits kept in 万/亿/兆 readings; changes apply immediately.',
        'settings.decimals.sample': 'e.g. {reading}',
      },
    };

    /** Row chrome matching the shipped General → Display preferences. */
    const ROW_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      padding: '16px 0',
      borderBottom: '0.5px solid var(--dsw-alias-border-l2)',
    };
    const ROW_TEXT_STYLE = {
      flex: 1,
      minWidth: 0,
      display: 'flex',
      flexDirection: 'column',
      gap: 4,
      paddingRight: 48,
    };
    const ROW_TITLE_STYLE = {
      fontSize: 14,
      fontWeight: 400,
      lineHeight: '22px',
      color: 'var(--dsw-alias-label-primary)',
    };
    const ROW_DESCRIPTION_STYLE = {
      fontSize: 12,
      fontWeight: 400,
      lineHeight: '18px',
      color: 'var(--dsw-alias-label-tertiary)',
    };
    const ROW_CONTROL_STYLE = { flex: 'none', display: 'flex', alignItems: 'center', gap: 12 };
    const SLIDER_STYLE = { width: 132, cursor: 'pointer', accentColor: 'var(--dsw-alias-brand-primary)' };
    const SAMPLE_STYLE = {
      minWidth: 76,
      textAlign: 'right',
      fontSize: 13,
      lineHeight: '20px',
      color: 'var(--dsw-alias-label-secondary)',
      fontVariantNumeric: 'tabular-nums',
    };

    /**
     * Settings row that chooses how many decimals every reading keeps.
     *
     * The range input publishes on `input`, so the choice applies while it
     * moves and never needs a save button. Its sample shows the live precision
     * for an unrelated constant, so the row reads as feedback rather than as a
     * second figure.
     * @param props - the slot's locale seat.
     * @returns the display-preference row.
     */
    function DecimalPlacesRow({ t }) {
      const [digits, setDigits] = React.useState(fractionDigits);
      const sample = chineseExactCount(12345678);
      const change = (event) => {
        setFractionDigits(Number(event.currentTarget.value));
        setDigits(fractionDigits);
      };
      return React.createElement('div', { style: ROW_STYLE },
        React.createElement('div', { style: ROW_TEXT_STYLE },
          React.createElement('div', { style: ROW_TITLE_STYLE }, t('settings.decimals.title')),
          React.createElement('div', { style: ROW_DESCRIPTION_STYLE }, t('settings.decimals.description')),
        ),
        React.createElement('div', { style: ROW_CONTROL_STYLE },
          React.createElement('input', {
            type: 'range',
            min: 0,
            max: MAX_FRACTION_DIGITS,
            step: 1,
            value: digits,
            'aria-label': t('settings.decimals.title'),
            onChange: change,
            style: SLIDER_STYLE,
          }),
          React.createElement('span', { style: SAMPLE_STYLE }, t('settings.decimals.sample', { reading: sample })),
        ),
      );
    }

    /**
     * Composer dock entry that owns the page-level watcher.
     *
     * The dock is mounted per session and torn down when the session closes, so
     * its effect gives the observer and the restore set an exact lifetime. A
     * development double-invoke re-runs this effect without unmounting the
     * entry for good, so an observer that is already watching is kept instead of
     * being disconnected and rebuilt.
     *
     * The `useChat` selector is how the entry learns each turn's exact total. It
     * keeps the latest Chat snapshot for the rewrite pass and returns a cheap
     * primitive that changes whenever accounting or nodes arrive, so the pass
     * re-runs and upgrades an entry that was first written from compact text.
     * The `useProjection` seat supplies the session's exact total for the
     * composer usage pill the same way.
     * @param props - dock slot props, including the Chat and projection seats.
     * @returns the hidden marker element.
     */
    function UnitWatcher({ useChat, useProjection }) {
      // The slot always supplies these seats; the guards only keep a different
      // host from crashing the entry, and each is constant for the component's life.
      const signal = useChat === undefined ? '' : useChat(chatSignal);
      const sessionUsage = useProjection === undefined ? undefined : useProjection('tokenUsage');
      rememberSessionUsage(sessionUsage);
      const sessionSignal = latestSessionTotal === undefined ? '' : String(latestSessionTotal);
      React.useEffect(function install() {
        if (observer !== null) return function keep() {};
        const watcher = new MutationObserver(handleMutations);
        observer = watcher;
        watcher.observe(document.body, { subtree: true, childList: true, characterData: true });
        rescanSurfaces();
        installDebugProbe();
        return function remove() {
          if (observer !== watcher) return;
          watcher.disconnect();
          observer = null;
          removeDebugProbe();
          restoreRewrittenText();
        };
      }, []);
      React.useEffect(function refresh() {
        rescanSurfaces();
      }, [signal, sessionSignal]);
      return React.createElement('span', {
        hidden: true,
        'data-chinese-numerical-unit': '',
        style: { display: 'none' },
      });
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(SETTINGS_NS, SETTINGS_COPY), 'chinese-numerical-unit: settings copy');
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'chinese-numerical-unit',
          order: 90,
        }, UnitWatcher));
        // The General → Display group owns this row; `slots.inject` waits for
        // that surface, so a host without the settings UI shows nothing.
        ctx.slots.inject('settings.general.group.display.item', () => ctx.slots.register({
          name: 'settings.general.group.display.item',
          id: 'chinese-numerical-unit-decimals',
          order: 31,
          locale: SETTINGS_NS,
        }, DecimalPlacesRow));
      },
    };
  },
});
