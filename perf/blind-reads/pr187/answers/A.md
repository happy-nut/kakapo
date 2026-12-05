# pr187 — reader A

## 1. What this change does

The JavaScript half rips out a per-line history menu and puts an IntelliJ-style blame gutter in its place,
in two views.

Before, `src/viewer/13-goto.js` had one IIFE (`wireSourceLineHistoryMenu`) that caught `contextmenu` on a
line number, worked out the line, and called `window.__kakapoHistory.openLine(path, line)`. After, that call
site is gone and the line number is no longer used at all. Right-clicking a line number now opens a
one-item dropdown that toggles attribution columns for the whole file, and the dropdown label flips between
`menu.showLineHistory` and `menu.hideLineHistory`.

Two near-parallel implementations sit behind that toggle, each with its own module-level state and its own
load sequence counter so a late `blame` promise cannot paint over a newer toggle:

- Files mode (`#source-body`): `sourceBlamePath` / `sourceBlameLines` / `sourceBlameAges` /
  `sourceBlameLoadSeq`. `showSourceBlame` sets a `source-blame-loading` class, awaits
  `window.kakapoGit.blame({ path })`, keys the records by line number, and `applySourceBlameIfActive`
  rewrites each `.source-row[data-line-index] > .num` cell's `innerHTML` into a blame element plus a
  `.source-line-number` span. `hideSourceBlame` drops the state and then calls
  `openSourceFile(openPath, false, { scrollTree: false })` to repaint the table clean.
- Review diff (`#diff2html-container`): `diffBlamePath` / `diffBlameLines {old,new}` / `diffBlameAges` /
  `diffBlameLoading` / `diffBlameLoadSeq`. `showDiffBlame` fires two `blame` calls, `{side:'old'}` and
  `{side:'new'}`, so base-only lines are not attributed to the working tree. `syncDiffBlameWrapper` puts
  `mc-diff-blame-loading` / `mc-diff-blame-visible` on the `.d2h-file-wrapper` and toggles `aria-hidden` on
  the existing `.mc-diff-gutter-layer`; `decorateDiffBlameGutterItem` paints one gutter item, ordering it
  `number | blame` on the base pane and `blame | number` on the working pane, with an
  `item.dataset.blamePaint` key so a repaint with identical content is skipped. `refreshDiffBlamePath` is
  the one entry point that re-syncs classes and then calls out to `refreshLayeredDiffGutters` and
  `invalidateAsymmetricDiffGeometry`, both guarded with `typeof … === 'function'`, i.e. they live in files
  this change does not touch.

Blame is deliberately scoped: `syncDiffBlameWrapper` and `decorateDiffBlameGutterItem` both require
`wrapper.closest('#diff2html-container')`, so a commit diff opened through the same layered renderer starts
clean. `buildBlameAgeBuckets` normalises commit dates per file into five buckets (0 = newest) used as
`mc-blame-age-N` classes, shared by both views. A zero hash renders as a non-clickable "uncommitted" span;
everything else renders as a `<button data-blame-sha data-blame-path>`, and a new click delegate on
`#diff2html-container` sends those to `window.__kakapoHistory.openCommit(sha, path)` — a different entry
point from the `openLine` the change deletes. All interpolated values go through `escapeHtml`.

The CSS half is **not** one feature. Roughly 100 of its 234 added lines are the blame gutter (widths pinned
at 164px, grid column orders per pane, the age palette, and `.mc-diff-connectors { display: none }` while
blame is up). The rest belongs to work whose JavaScript is not in this change at all:

- language-server diagnostics: `--diag-error` / `--diag-warning` tokens in both themes,
  `::highlight(kakapo-diag-error|warning)` wavy underlines, `.source-row.has-diagnostic > .num::before`
  gutter dots, and a `.diag-tooltip`;
- source-tab overflow: `.source-tabs` loses `overflow-x: auto` and `scrollbar-width: thin` for
  `overflow: hidden`, plus `.source-tab-overflowed { display: none }`, a `.source-tab-overflow` button and a
  `.source-tab-overflow-menu`;
- review comments marked "possibly addressed": `.mc-card.mc-addressed`, `.mc-addressed-tag`, `.mc-reopen`;
- a dock-panel geometry change: `.dock-panel` goes from `inset: 5vh 5vw` to a centred
  `min(1048px, 100vw - 48px)` with `transform: translateX(-50%)`, with matching edits to
  `.mc-inline-editor-host`, `body.dock-maximized`, the narrow-width media block, and new
  `.dock-bar button` rules.

So what you are merging is one feature's JavaScript plus four features' stylesheet. Whoever merges it should
know that before reading the diff as a single thing.

## 2. What might break

Ranked by likelihood times blast radius.

1. **Neither paint entry point is called from anywhere in this change** —
   `src/viewer/13-goto.js`, `decorateDiffBlameGutterItem` and `refreshSourceBlamePaint`. Both are new
   functions with no call site in either changed file, and the change is only two files. Their own comments
   say someone else calls them ("Called after source-table repaints"), and the sibling helpers they do call
   (`refreshLayeredDiffGutters`, `invalidateAsymmetricDiffGeometry`, `diffSideTables`, `diffWrapperByPath`)
   are all `typeof`-guarded, which says the renderer that would call them is in an untouched file. An
   untouched file cannot call a function that did not exist. What you would see on the diff side: right-click
   a line number, pick "Show line history", and both number columns jump to 164px
   (`.mc-diff-blame-visible|loading .d2h-code-side-linenumber`), the connector ribbon disappears
   (`.mc-diff-connectors { display: none }`), and no date or author ever appears — 164px of empty gutter per
   pane, with the code edge shoved right. On the source side: blame appears once, then vanishes on the first
   fold, Markdown/raw toggle or watch refresh, because nothing re-paints after the table is rebuilt.

2. **A source-view attribution is not clickable** — `src/viewer/13-goto.js`, the `click` delegate added at
   the end of `wireDiffLineHistoryMenu`. It is attached to `#diff2html-container` only. The source-view
   buttons that `applySourceBlameIfActive` writes live in `#source-body`, and
   `wireSourceLineHistoryMenu` gains no click listener. Since `data-blame-sha` is introduced by this change,
   no pre-existing handler can be catching them either. What you would see: in Files mode (Cmd+1) the
   date/author cell shows `cursor: pointer` and the hover tint from `.source-blame-entry:hover`, and
   clicking it does nothing at all — while the header comment three lines above promises that "clicking an
   attribution reuses the existing read-only commit-diff workspace".

3. **The source gutter label is re-read out of the cell it just overwrote** —
   `src/viewer/13-goto.js`, `applySourceBlameIfActive`, the line `var label = cell.textContent ||
   String(lineIndex + 1)`, together with `clearSourceBlamePaint`, which removes two classes and restores no
   markup. The function is not idempotent: the first paint turns the cell's text into
   date + author + number, so a second paint over an un-rebuilt cell takes all of that as the new line
   label. `refreshSourceBlamePaint` is exactly `clearSourceBlamePaint()` then `applySourceBlameIfActive()`,
   so it is safe only if its caller genuinely rebuilt the `.num` cells. What you would see: line numbers in
   the gutter turn into run-together strings like `2026-04-11Jane Doe417`, growing on every repaint. The
   same root cause makes a failed hide visible: if `hideSourceBlame` cannot repaint (empty
   `viewer.dataset.openPath`, or `openSourceFile` not a function), the classes come off but the injected
   markup stays, and since blame markup precedes the number inside an `overflow: hidden; white-space: nowrap`
   cell, the gutter shows clipped date text and no line numbers at all.

4. **The base/working side is decided by object identity across two different element types** —
   `src/viewer/13-goto.js`, `diffBlameSideName`, `return side === tables.left ? 'old' : 'new'`. The `side`
   that the contextmenu path matches is a `.d2h-file-side-diff`, while `diffSideTables` is named for tables.
   If the element handed to `decorateDiffBlameGutterItem` is not identity-equal to `tables.left`, every row
   on both panes is labelled `'new'`. What you would see: the base (left) pane shows the working tree's
   authors for lines that only exist in the base, and its columns come out in the wrong order
   (`blame | number` instead of `number | blame`), which collides with
   `.d2h-file-side-diff:first-child .mc-diff-gutter-number { grid-template-columns: max-content minmax(0,1fr) }`
   — the number ends up in the stretch column and the date in the fixed one, so the date clips.

5. **Source tabs lose their scrollbar before gaining their overflow menu** — `src/viewer.css`,
   `.source-tabs`, where `overflow-x: auto` and `scrollbar-width: thin` are replaced by `overflow: hidden`,
   with `.source-tab.source-tab-overflowed { display: none }` and `.source-tab-overflow` added. No
   JavaScript in this change sets `source-tab-overflowed` or builds that button. What you would see: open
   more tabs than fit the bar and the extra ones are clipped with no scrollbar and no "»" button — silently
   unreachable, where before you could scroll to them.

## 3. What I could not determine

- **Who, if anyone, calls `refreshSourceBlamePaint` and `decorateDiffBlameGutterItem`.** This is the whole
  of risk 1 and I cannot settle it: no find-usages, no symbol index, and the renderer that would call them
  is in a file the change does not touch and so is not here. If that renderer already guard-calls hooks of
  exactly these names, risk 1 evaporates. One grep would decide it.
- **The shape of `window.kakapoGit.blame`.** Whether it accepts `{ side: 'old' | 'new' }` at all (the old
  code only ever called `lineLog`), whether it ignores an unknown option and returns the same working-tree
  blame twice — which is precisely the base-line misattribution the comment says the two calls exist to
  avoid — and whether `record.date` really is `YYYY-MM-DD`. `buildBlameAgeBuckets` does
  `Date.parse(date + 'T00:00:00Z')` and filters on `Number.isFinite`; any other format silently yields an
  empty bucket map, `sourceBlameAges.get(hash) || 0`, and every line painted as newest (`mc-blame-age-0`,
  green). I also cannot tell whether `record.line` is 1-based on both sides, which `lineIndex + 1` assumes.
- **Whether `window.__kakapoHistory.openCommit` exists**, and whether this file was the only caller of
  `openLine`. If it was, per-line history is now dead code reachable from nothing, and if `openCommit` is
  not there the new click delegate fails silently through its own `typeof` guard.
- **Whether `menu.hideLineHistory` exists in the locale tables.** It is a new key in both menus; if it is
  missing the item renders as the raw key or empty. Separately, I cannot tell whether leaving the key named
  "line history" for a file-blame toggle was intended — the menu now says one thing and does another.
- **Whether the element with `id="source-body"` also carries `class="source-body"`.** Every blame rule in
  the stylesheet is written `.source-body.source-blame-visible` / `.source-body.source-blame-loading`, while
  the JavaScript does `document.getElementById('source-body').classList.add(...)`. If the class is not on
  that element, none of the source blame CSS applies and `--source-gutter-width` is never set, leaving the
  injected date/author text unstyled inside the number cell.
- **Who reads `--source-gutter-width`.** It is declared on `.source-body` here, and the rule that consumes
  it is inside one of the folded runs, so I cannot check that the consumer is a descendant that inherits it
  rather than a sibling or an overlay.
- **Whether anything establishes a container for `100cqw`** in
  `.mc-diff-blame-visible .d2h-file-side-diff:first-child .mc-diff-gutter-layer { left: calc(100cqw - 164px) }`.
  Without a `container-type` ancestor that unit falls back to the viewport, which would park the base pane's
  blame column off the pane. The declaration that would tell me is in a folded run.
- **What `escapeHtml` does with a non-string.** `escapeHtml(entry.lineNumber)` is the only call passing
  something that is probably a number; the first 115 lines of the file, where it is likely defined along
  with `t` and `showCustomDropdown`, are folded away.
- **Whether `openSourceFile(path, false, { scrollTree: false })` preserves caret, scroll and fold state.**
  Turning blame off re-opens the file while turning it on does not, and that asymmetry is the kind that
  loses the reader's place. I have no way to run it.
- **Whether the four other CSS features already have their JavaScript in the base.** With no commit
  message, no PR description, no base label and no third file, I cannot tell whether this stylesheet is
  catching up to shipped behaviour or shipping ahead of it. Risk 5 depends entirely on that answer.
- **Whether `pointer-events: auto` on the gutter layer while blame is up steals clicks** that previously
  fell through to the code cell (line selection, a caret, a comment affordance). The base rule that it
  overrides is not in view.
- **Anything a run would have told me.** No diagnostics, no tests, no screenshot: I never saw this render,
  so every layout claim above is read off the declarations, not observed.
