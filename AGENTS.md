# AGENTS.md

Guidance for anyone — human or coding agent — changing this repository.

## What this plugin is

A DeepSeek Harness **bundle** that changes one thing: the numbering rule of
token usage figures in the Web UI. Every token count becomes a Chinese myriad
reading with one decimal place (`1.2亿 tok`, `120万 tok`, `1.2万 tok`), and a
count below 10,000 keeps the shipped rendering. Nothing else in the page may
change. `README.md` holds the user-facing description; this file holds the rules
that keep a change safe.

## Layout

| Path | Role |
|---|---|
| `package.json` | bundle manifest: `dsh.bundle.patch` plus the `dsh.client` browser half |
| `cordis.patch.yml` | the one Loader row that names this package |
| `index.js` | Host half. Deliberately empty — every change happens in the page |
| `client.js` | the whole plugin: numbering rule, surface recognition, DOM rewriting |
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
   `[data-composer-stat]` readings, a token accounting dialog
   (`[data-turn-usage-details]`, `[data-session-stats-usage]`,
   `[data-session-stats-details]`, or a panel heading carrying the token usage
   title), and a bare compact reading inside an action button. Never widen this
   to "any number that looks like a count". The requirement is explicit: other
   numbers in the Harness UI must not change.
2. **User content is never a surface.** `isContentIsland` rejects anything inside
   `pre`, `code`, or `[data-document-markdown]`: the sidebar's Markdown and code
   previews are documents the user is reading, and a source line such as
   ``123,456,789 tok   ->   1.2亿 tok`` reads exactly like a token figure. The
   bare-reading rule additionally requires the text node to hold one reading and
   nothing else, which is the second guard against the same mistake.
3. **Reversibility.** Every write goes into `rewrittenText` with the original
   value, and `restoreRewrittenText()` puts it back. A new rewrite path that
   skips the record breaks uninstalling the plugin.
4. **Lifetime.** Resources are created inside a `ctx.effect`-owned component and
   cleaned up by it. The observer's lifetime is React's effect lifetime, not the
   plugin's.
5. **No other-plugin imports.** Do not require, override, or reach into
   `@deepseek-ai/dsh-client-*` internals. `client.js` depends on `react` and on
   DOM hooks only.
6. **Display resources.** Keep `meta.title`, `meta.description`, and `icon.svg`
   describing the actual behavior and update the locales whenever behavior
   changes. Also keep the `files` list in `package.json` in sync when adding or
   removing a runtime file.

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
   and round to one decimal place;
3. if that reading reaches `10000`, the value belongs to the next unit up —
   re-read with it (`99,999,999` is `1亿`, never `10000万`);
4. a reading that is a whole number drops the decimal (`12,000,000` is `1200万`).

Recognition (`EXACT_READING`, `COMPACT_READING`, `BARE_READING`,
`PANEL_NUMBER`, `PANEL_COMPACT`) must keep refusing:

- a `tok/s` rate (`12.5K tok/s`);
- a hyphenated compound (`1.2M-token`);
- a plural noun (`1.2M tokens`);
- a reading that starts inside a word or a path (`abc1.2M`, `a/1.2M`).

Each of those has a case in `test/format-check.cjs`. Add a case with any change
to the patterns. The compact patterns are deliberately lookahead-based: an
optional ` tok` group followed by another assertion backtracks and matches a
shorter prefix, so the terminator must be expressed as a lookahead, as it is
now.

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
