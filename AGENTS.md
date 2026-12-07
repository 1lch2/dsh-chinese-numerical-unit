# AGENTS.md

Guidance for anyone — human or coding agent — changing this repository.

## What this plugin is

A DeepSeek Harness **bundle** that changes one thing: the numbering rule of
token usage figures in the Web UI. Every token count becomes a Chinese myriad
reading with the configured decimal count — one by default, 0 to 3 from the
settings row (`1.2亿 tok`, `1200.0万 tok`, `1.2万 tok`) — and a count below
10,000 keeps the shipped rendering. Nothing else in the page may change.
`README.md` holds the user-facing description; this file holds the rules that
keep a change safe.

## Layout

| Path | Role |
|---|---|
| `package.json` | bundle manifest: `dsh.bundle.patch` plus the `dsh.client` browser half |
| `cordis.patch.yml` | the one Loader row that names this package |
| `index.js` | Host half. Deliberately empty — every change happens in the page |
| `client.js` | the whole plugin: numbering rule, surface recognition, DOM rewriting, settings row |
| `locale/en.json`, `locale/zh.json` | `meta.title` / `meta.description` for the plugin list |
| `icon.svg` | the plugin's list icon |
| `test/format-check.cjs` | asserts the numbering rule, run with plain `node` |
| `test/dom-check.cjs` | asserts which text nodes the rewriting pass may touch |
| `README.md`, `AGENTS.md`, `LICENSE` | user documentation, this file, and the MIT license |
| `.gitignore`, `.gitattributes` | repository hygiene: never-commit paths and LF line endings |

There is no build step: the host serves `client.js` as-is, so it must stay
plain JavaScript in the `window.__ModuleLoader__.load({ id, factory })` form and
may only require modules on the shell's baseline table (`react`).

## Commands

```powershell
node --check client.js        # syntax
node test/format-check.cjs    # numbering rule; exits non-zero on a failure
node test/dom-check.cjs       # surface recognition and content exclusion
```

Run all three after any edit to `client.js`.

## Hard constraints

1. **Scope.** Only the three recognized surfaces may be rewritten:
   `[data-composer-stat="usage"]` session readings (their exact total comes from
   the `tokenUsage` projection) and other `[data-composer-stat]` readings, a
   token accounting dialog
   (`[data-turn-usage-details]`, `[data-session-stats-usage]`,
   `[data-session-stats-details]`, or a panel heading carrying the token usage
   title), and the action-bar usage entry, which renders its own label in front
   of the figure (`用量 16.6M tok`). Never widen this to "any number that looks
   like a count". The requirement is explicit: other numbers in the Harness UI
   must not change.
2. **User content is never a surface.** `isContentIsland` rejects anything inside
   `pre`, `code`, or `[data-document-markdown]`: the sidebar's Markdown and code
   previews are documents the user is reading, and a source line such as
   ``123,456,789 tok   ->   1.2亿 tok`` reads exactly like a token figure.
3. **A labelled figure needs two more limits.** The action entry is accepted only
   when the reading is inside a button whose figures compute to
   `font-variant-numeric` other than `normal`, and only when a label of at most
   `LABEL_LIMIT` characters with no digit and no 万亿 precedes the figure. Both
   limits are load-bearing: without them a chat reply that writes
   `本轮对话合计消耗 1.2M tok` or `第 3 步 1.2M tok` would be rewritten.
   The entry is classified **before** the dialog-heading marker: after one
   rewrite its own 万/亿 reading would otherwise satisfy that marker, and every
   later pass would replace the exact total with the compact conversion (the
   real-page `630.4万 -> 630.0万` regression). The computed keyword must be
   compared as text (`String(value)`), because the browser returns a
   `CSSKeywordValue` object and an object is never `'normal'`.
4. **The action entry shows the exact total.** dsh rounds the compact text before
   rendering it (`25,682,000` arrives as `25.7M`), so the entry reads
   `TurnTailChatData.tokenUsage.totalTokens` from the same `ChatSnapshot` the
   expanded dialog uses, through the dock slot's documented `useChat` selector.
   Resolution tries the location index (`locations.getTurn` → `nodes.get`), then
   the materialized-node reader (`nodes.values()`), then the flat `legacy.nodes`
   slice; never re-derive the total from rendered text when the snapshot has it,
   because that double rounding is the bug this rule prevents. Missing snapshot
   data must degrade to the compact conversion, never to a wrong number or a
   crash.
   The composer usage pill follows the same rule through the dock slot's
   `useProjection('tokenUsage')` seat: its dialog prints the exact projected
   total, so the plugin folds the four disjoint buckets
   (`uncachedInputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`)
   and renders that total. `useProjection` is a documented standard slot prop;
   an absent or malformed projection degrades to the compact conversion.
5. **Content that predates the observer needs a pass.** The page renders the
   composer pill and already-ended turns before this plugin's client module
   loads, and no mutation ever touches those nodes afterwards. `rescanSurfaces()`
   therefore runs once from the install effect, over
   `[data-turn-tail]`, `[data-composer-stat]` and the dialog hooks. The
   `useChat` selector also returns a cheap `nodes:turns:order` signal, and the
   projection's total is the second signal, so the effect keyed on both rescans
   when accounting, nodes, or the session total arrive, which is what upgrades
   an entry first written from compact text. Removing either path reintroduces
   "M" on a freshly loaded page or a chip that disagrees with its dialog — both
   were observed.
6. **Reversibility.** Every write goes into `rewrittenText` with the original
   value, and `restoreRewrittenText()` puts it back. A new rewrite path that
   skips the record breaks uninstalling the plugin.
7. **Lifetime.** Resources are created inside a `ctx.effect`-owned component and
   cleaned up by it. The observer's lifetime is React's effect lifetime, not the
   plugin's.
8. **No other-plugin imports.** Do not require, override, or reach into
   `@deepseek-ai/dsh-client-*` internals: `client.js` depends on `react`, the
   documented slot props (`useChat`, `useProjection`), and DOM hooks only. Slot
   props and the contracts they receive are the supported seam; a package's
   private formatters and locale dictionaries are not.
9. **Display resources.** Keep `meta.title`, `meta.description`, and `icon.svg`
   describing the actual behavior and update the locales whenever behavior
   changes. Also keep the `files` list in `package.json` in sync when adding or
   removing a runtime file.
10. **The decimal count is a client-local setting.** The General → Display row
   (`settings.general.group.display.item`) owns it; a slider change writes
   `fractionDigits` and re-runs `rescanSurfaces()` so every already-rewritten
   node is re-derived from its recorded shipped text (never re-read the
   plugin's own output). The choice persists in `localStorage` under
   `dsh-chinese-numerical-unit:fractionDigits`; a blocked storage must keep the
   in-memory choice working. The Host half stays inert, so this bundle still
   declares no runtime dependencies and needs no settings document schema.

## Why the plugin rewrites text instead of rendering a slot

This is the one design decision worth understanding before proposing a
refactor. The shipped numbering rule lives in private formatters inside
`@deepseek-ai/dsh-client-ui-chat` / `dsh-client-ui-conversation`, and the copy
around each figure comes from those packages' own locale dictionaries. The
Client locale service rejects a second `register` for an existing
`(namespace, locale)` pair, and the formatters are not exported, so a plugin
cannot substitute the rule at the source. Replacing the shipped dock cell would
mean re-implementing its markup, CSS, and dialog behavior for a fraction of the
surface. Rewriting rendered text is therefore the narrowest mechanism that
covers every token figure consistently — but it is a workaround, and it must
stay as constrained as it is today.

## Numbering rule (the contract test/ enforces)

`chineseUnitDigits(value)`:

1. `value < 10000` → `null`, meaning "leave the shipped text alone";
2. otherwise pick the largest unit (兆 / 亿 / 万) not exceeding `value`, convert,
   and round to the configured decimal count;
3. the configured decimal count is **always** emitted (`10000` is `1.0万` and
   `12000000` is `1200.0万` at the default one place; at zero places they are
   `1万` and `1200万`). Do not "tidy" the decimals away: the same total reaches
   this function both as an exact rendering (`25,682,000`) and as a compact one
   (`25.7M`), and deciding per value whether to show `.0` made the two forms
   disagree;
4. if that reading reaches `10000`, the value belongs to the next unit up —
   re-read with it (`99,999,999` is `1.0亿`, never `10000.0万`).

The compact text is rounded by dsh before this plugin sees it (`25,682,000`
arrives as `25.7M`). That is why the action entry reads the exact total from the
Chat snapshot instead of trusting its own rendered input; only when the snapshot
carries no accounting for the turn does the compact conversion remain, and then
`2570.0万` can legitimately differ from the dialog's `2568.2万`.

Recognition (`EXACT_READING`, `COMPACT_READING`, `BARE_READING`,
`PANEL_NUMBER`, `PANEL_COMPACT`) must keep refusing:

- a `tok/s` rate (`12.5K tok/s`);
- a hyphenated compound (`1.2M-token`);
- a plural noun (`1.2M tokens`);
- a reading that starts inside a word or a path (`abc1.2M`, `a/1.2M`).

Each of those has a case in `test/format-check.cjs`. Add a case with any change
to the patterns. Two traps live in the patterns: the compact form's terminator is
a lookahead, because an optional ` tok` group followed by another assertion
backtracks and matches a shorter prefix; and the left boundary is checked in code
by `startsReading` (Latin word, digit, dot, slash, backslash or hyphen) rather
than by a lookbehind, because the same pattern is searched from an offset when a
reading follows a label and a lookbehind would then reject the label's own last
character. Han characters are deliberately allowed on the left — the shipped
action renders `用量 16.6M tok` with no separator.

## Testing notes

- Both test files slice the code they evaluate out of `client.js` by marker
  comments: `format-check.cjs` runs from `/** Native Chinese myriad units` to
  `/**\n     * Find the token surface`, and `dom-check.cjs` runs from the same
  start to `/** Page-level watcher`. Renaming, moving, or deleting one of those
  markers silently narrows what a test evaluates, so a marker change belongs in
  the same commit as the test change.
- `format-check.cjs` covers the pure helpers; `dom-check.cjs` covers surface
  recognition against a minimal fake DOM, whose `matches` must keep accepting
  attribute selectors. A tag-name-only stub passes the dialog case for the wrong
  reason — that happened once.
- When changing the labelled action path, measure positions from a match's own
  `index`, never from `0`: `labelLength` once read the combined `16.6M tok` match
  and computed an 8-character label, and the whole-node remainder check once
  sliced from `0`, so a mid-node reading looked like it ended the node. Both
  produced a silently unchanged chip.
- `dom-check.cjs` fakes a `ChatSnapshot` around `rememberChat` and a
  `tokenUsage` projection around `rememberSessionUsage`, then checks both
  exact-total paths: each entry uses its exact total, an already-rewritten chip
  or pill upgrades when the total arrives later (the pass parses the shipped
  text, never its own output), and the compact conversion is the fallback.
  Extend those cases whenever `resolveTurnTotal`, `sessionTokenTotal`,
  `tokenSurface`'s composer branch, or the `useChat` / `useProjection` plumbing
  changes.
- The fake DOM derives `textContent` from its children on every read. A copy
  taken at construction hid the chip's own 万 reading, so the dialog-marker
  reclassification that downgraded `2568.2万` to `2570.0万` on a rescan passed
  the suite unnoticed. Never cache `textContent` in the stub.
- `format-check.cjs` also drives `setFractionDigits` through 0, 1, 2 and 3
  places and checks the clamp (`9` → 3, `-2` → 0, non-numeric → the default).
  Add a case when the rounding or unit-carry rule changes.
- Neither test proves what the real page renders. A change to `tokenSurface`,
  `rewriteSubtree`, or the fallback's `computedStyleMap` walk needs a page check;
  in a browser that lacks `computedStyleMap` the fallback declines, which is the
  intended conservative behavior.
- To verify in a browser: refresh the dsh Web page, then confirm the numbering on
  a token figure, that an unrelated figure (turn count, percentage, duration) is
  unchanged, and that a Markdown or code preview in the right sidebar still shows
  its source verbatim. Reading
  `document.querySelector('[data-composer-stat="usage"]').textContent` and
  scanning `document.body.textContent` for remaining `[\d,]{5,} tok` is enough
  for the first two.
- While mounted, the entry installs a read-only probe at
  `window.__dshChineseUnitDebug`. Its `chat()` reports whether the Chat snapshot
  reached the plugin, `session()` reports the resolved session total, `turns()`
  maps resolved turn numbers to exact totals, `chips()` lists each rendered
  entry's text, and `pills()` lists the composer stats. A "chip disagrees with
  its dialog" report is diagnosed with `__dshChineseUnitDebug.turns()` and
  `chips()`; a "session pill disagrees with its dialog" report with `session()`
  and `pills()`: `chat() === false` or `session() === undefined` means the slot
  prop never delivered, a missing turn in `turns()` means the snapshot has no
  accounting for it, and a present total next to an unconverted chip means the
  rescan paths did not run. Remove the probe when it stops earning its keep.

## Installing a change

Install through the Harness `plugin_manager` (`install_bundle` with this
directory), never by editing the profile's `package.json` or `cordis.patch.yml`
by hand. An already-installed bundle needs a page refresh before the new
`client.js` is loaded; installation alone does not prove the page changed.

## Open-source housekeeping

The repository is initialized on `main`, and `.gitignore` / `.gitattributes`
hold the dependency, editor, and line-ending rules: text files are stored with
LF, binaries are left alone. Add a new binary asset's extension to
`.gitattributes` when one is introduced.

The package is MIT (`LICENSE`) and declares `author`, `license`, and `keywords`.
Before publishing, decide the real package name — it is still the local
`@local/...` scope — add a `repository` field, and keep `version` bumped for
behavior changes plus matching entries in `README.md` and the two locale files.
The bundle's own code has no dependencies; React and the Cordis runtime arrive
from the shell's module table, so `package.json` must not grow runtime
dependencies without checking the shell baseline first.
