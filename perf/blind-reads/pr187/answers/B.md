# pr187 — reader B

## 1. What this change does

It replaces a per-line "show the commits that changed this line" context-menu action with an
IntelliJ-style blame gutter, in two places, and rewires what clicking an attribution opens.

Before, right-clicking a line number in the source view (`wireSourceLineHistoryMenu`) read the line
index, required `window.kakapoGit.lineLog`, and handed `(path, line)` to
`window.__kakapoHistory.openLine`. After, the same right-click requires `window.kakapoGit.blame`, no
longer computes a line at all, and opens a one-item toggle: show or hide blame for the whole open file.
The old `lineLog`/`openLine` call sites are both deleted here; the new click target is
`__kakapoHistory.openCommit(sha, path)`.

The machinery is two parallel, module-level state sets, one active path each:

- source: `sourceBlamePath` / `sourceBlameLines` (a `Map` from 1-based line to record) / `sourceBlameAges`
  / `sourceBlameLoadSeq`, with `showSourceBlame` → one `kakapoGit.blame({path})` call,
  `applySourceBlameIfActive` rewriting every `.source-row[data-line-index] > .num` cell's `innerHTML`
  to `[blame entry][line number]`, and `hideSourceBlame` reopening the file via `openSourceFile`.
- diff: `diffBlamePath` / `diffBlameLines = {old, new}` / `diffBlameAges` / `diffBlameLoading` /
  `diffBlameLoadSeq`, with `showDiffBlame` issuing **two** calls (`side: 'old'` and `side: 'new'`) so the
  base pane is not attributed from the working tree, `syncDiffBlameWrapper` toggling
  `mc-diff-blame-loading` / `mc-diff-blame-visible` on the wrapper, and
  `decorateDiffBlameGutterItem` painting one gutter item — line number outside, blame inside, mirrored
  per side — behind an `item.dataset.blamePaint` idempotency key. Both guard stale responses with a
  sequence number, and `syncDiffBlameWrapper` / `decorateDiffBlameGutterItem` deliberately scope blame
  to wrappers inside `#diff2html-container`, so commit diffs open clean.

`buildBlameAgeBuckets` is shared: it parses `record.date + 'T00:00:00Z'`, normalises each record into
one of five buckets by its position in the file's own newest→oldest span, and the renderers emit
`mc-blame-age-0..4`.

The CSS half widens both gutters to 164px (source: `--source-gutter-width: clamp(164px, 16vw, 188px)`),
turns `.num` and `.mc-diff-gutter-number` into two-column grids so the code edge does not move, mirrors
the column order per pane, hides `.mc-diff-connectors` while blame is up, and defines the five age
washes once for both views.

Two things the merger should know about the CSS file, because they are not the feature. First, it also
ships finished styling for three things whose JavaScript is not in this change: language-server
diagnostics (`--diag-error`/`--diag-warning` in both themes, two `::highlight(kakapo-diag-*)` rules,
`.source-row.has-diagnostic > .num::before` gutter dots, `.diag-tooltip`), a source-tab overflow control
(`.source-tab-overflow`, `.source-tab-overflow-menu`, `.source-tab.source-tab-overflowed{display:none}`),
and "possibly addressed" review comments (`.mc-card.mc-addressed`, `.mc-addressed-tag`, `.mc-reopen`).
Second, it reshapes the floating dock panel from a 5vh/5vw inset to a centred `min(1048px, 100vw-48px)`
column (plus the narrow-window override and `dock-maximized` reset), and it **removes** the source tab
strip's `overflow-x: auto` and `scrollbar-width: thin` in favour of `overflow: hidden`. Those are
unrelated to blame and are the parts I would ask about before merging.

## 2. What might break

1. **Diff blame never paints anything.** `decorateDiffBlameGutterItem` (13-goto.js:286) is defined and
   called from nowhere in this change, and the layered gutter renderer that would call it
   (`refreshLayeredDiffGutters`, reached only through a `typeof` guard) is not one of the two changed
   files. If that renderer does not already call a hook of exactly this name, then right-clicking a diff
   gutter and choosing the item gives you: both gutters jumping to 164px, the coloured connector ribbons
   between the panes vanishing (`.mc-diff-blame-visible .mc-diff-connectors{display:none}`), and a wide
   empty column where the dates should be — permanently, because `mc-diff-blame-visible` is set from the
   two maps being non-null, not from anything having painted. Nothing logs and the menu then offers
   "hide", so it looks like a hang rather than a missing call.

2. **Source blame disappears on the first repaint, and the menu then lies about it.** Same root:
   `refreshSourceBlamePaint` (13-goto.js:212) is defined, documented as "called after source-table
   repaints (folding, Markdown/raw switching, and watch updates)", and called from nowhere in this
   change. The `source-blame-visible` class lives on `#source-body`, which survives a table rebuild,
   while the painted `.num` cells do not — so after a fold or a raw toggle you keep a 164–188px gutter
   with a bare line number adrift in it, `sourceBlameEnabled(path)` still returns true, and the next
   right-click offers "hide line history" for blame you can no longer see. If instead something unseen
   *does* call it, the other fork bites: `applySourceBlameIfActive` recovers the label with
   `var label = cell.textContent || String(lineIndex + 1)` (line 176) and has no paint key, so a second
   apply over an already-painted cell reads its own output back and the line numbers become
   `2026-12-05Alice142`, growing with each repaint. The diff twin has `item.dataset.blamePaint` precisely
   to stop this; the source path never got one.

3. **Source-view attributions are dead buttons.** The `[data-blame-sha]` click listener is registered
   inside `wireDiffLineHistoryMenu` on `#diff2html-container` (13-goto.js:385). The source view's
   entries are `<button data-blame-sha>` inside `#source-body` (line 189), which is not in that
   container, and `wireSourceLineHistoryMenu` adds only a `contextmenu` listener. So in the file view the
   attribution has `cursor: pointer`, a hover wash and a `:focus-visible` style, and clicking it does
   nothing — while the comment the change puts at the head of the feature (lines 122–124) says clicking
   an attribution reuses the commit-diff workspace. Secondary effect of the same markup: every visible
   line now contributes a focusable button, so Tab inside either view walks the gutter one line at a
   time.

4. **The age gradient collapses to one colour, silently.** `buildBlameAgeBuckets` (line 125) only
   survives `Date.parse(String(record.date) + 'T00:00:00Z')`, i.e. a bare `YYYY-MM-DD`. Any other shape
   from `kakapoGit.blame` — an ISO string with a time, git's default `2026-12-05 14:03:11 +0900`, an
   epoch — makes every entry `NaN`, the filter empties `dated`, the function returns an empty `Map`, and
   both renderers' `(ages.get(record.hash) || 0)` then paint *every* row `mc-blame-age-0`, the brightest
   "just changed" green. You would see a uniform green gutter with no gradient and no error; the same
   `|| 0` also paints any genuinely missing hash, the all-zero uncommitted one included, as the newest.
   The same function's `Math.max.apply(Math, dated.map(...))` spreads one argument per blamed line, so a
   file past the engine's argument limit throws inside the `.then` success handler, which the sibling
   rejection handler does not catch — blame then sticks in `source-blame-loading` forever.

5. **Many open tabs become unreachable.** `.source-tabs` (viewer.css:1351) loses `overflow-x: auto` and
   `scrollbar-width: thin` for `overflow: hidden`, and `.source-tab.source-tab-overflowed` is now
   `display: none` — but no JavaScript in this change measures overflow, marks that class, or renders the
   `.source-tab-overflow` button the new rules style. If that script is not already in the tree, opening
   more tabs than the strip is wide hides them with no scrollbar and no menu to reach them, where before
   you could scroll the strip. This is collateral: it has nothing to do with blame.

## 3. What you could not determine

- Whether anything calls `decorateDiffBlameGutterItem` or `refreshSourceBlamePaint`. This is the single
  question that decides risks 1 and 2, and the material has no caller counts, no find-usages, and does
  not include the gutter renderer or the source repaint path. I also could not see whether a source
  repaint rebuilds the `.num` cells or only re-shows rows, which picks which of the two forks of risk 2
  you get.
- Whether `window.kakapoGit.blame` exists at all, and its record shape (`line`, `date`, `author`, `hash`,
  `summary`) and line base. The guard that used to test `lineLog` now tests `blame`; if `blame` is not on
  that bridge, the source line-number context menu stops appearing entirely and the old line-history
  feature goes with it. The date format in particular is risk 4.
- Whether `blame` honours the new `side: 'old' | 'new'` option. If it ignores unknown keys, both promises
  return the same working-tree rows, `diffBlameLines.old === diffBlameLines.new` in content, and the base
  pane is attributed to the current revision — exactly what the comment at line 241 says the two calls
  are there to prevent, and silent when wrong.
- What `diffSideTables(wrapper)` returns. `diffBlameSideName` decides the side by `side === tables.left`,
  where `side` is the element the caller passes; if those are different kinds of node (a
  `.d2h-file-side-diff` versus a `<table>`), the comparison is never true, every row resolves to `'new'`,
  and the fallback is a wrong answer rather than an error.
- Whether `escapeHtml` escapes `"`. `record.summary` and `record.hash` go into a `title="..."` attribute
  and `record.hash`/`path` into `data-` attributes; commit summaries come from the repository, so if that
  helper only handles `& < >` a summary containing a quote breaks out of the attribute.
- Whether `menu.hideLineHistory` exists in the locale tables. It is a new `t()` key in both menus and no
  locale file is among the two changed files; `menu.showLineHistory` is the only one the base used.
- Whether anything outside `.source-body` aligns to `--source-gutter-width`. The variable is declared only
  on that element, so a sticky header, caret overlay or fold ribbon that is a sibling rather than a
  descendant would keep the old width and sit ~164px out. I also could not check whether
  `.d2h-file-side-diff` is a query container, which `left: calc(100cqw - 164px)` depends on.
- What `openSourceFile(path, false, { scrollTree: false })` costs. Hiding source blame reopens the file
  rather than repainting it, so I could not tell whether caret, scroll position and folds survive; and
  because `hideSourceBlame`'s guard is `if (path && sourceBlamePath !== path) return`, a bare
  `hideSourceBlame()` from anywhere reopens the file even when blame was never on. Whether anyone calls it
  that way is, again, a caller question I cannot answer.
- Whether the five `mc-blame-age-*` washes were looked at in the light theme. They are literal hexes
  outside the light-theme block, unlike `--diag-error`/`--diag-warning`, which this same change gave a
  light twin.
- Whether the diagnostics and addressed-comment CSS has live JavaScript behind it, or is arriving ahead
  of (or behind) it. No tests, no diagnostics and no run of anything were available, and the change has no
  description or commit message to say which of the five features in it is the point.
