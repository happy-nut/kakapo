# Reader B — pr136-budget

## 1. What this change does

`src/viewer/11-render-http.js` stops building the whole source table in one pass. `renderSourceTable(file,
query)` used to walk every line and emit a `<tr>` inline in that loop. It is now split in two: a cheap walk
that fills `rowStarts`, one entry per *visual* row (a fold occupies one entry), and a `rowHtml(index)`
closure holding the row markup that used to be inline. `build(fromRow, toRow)` emits any contiguous slice of
those rows on demand.

On top of that sits a progressive fill. `sourceProgressiveLimits()` returns the three numbers that govern it:
`minRows: 2000` (below this, render in one shot), `windowRows: 400` (painted immediately, around the caret),
`chunkRows: 2000` (appended afterwards). With a search query, or under `minRows`, the function returns the
whole table exactly as before. Otherwise it paints a window around the caret — the caret row is found by a
binary search over `rowStarts` for the last row whose start line is at or before the caret, so a folded caret
lands on its fold row — and stands the rest of the file up as `<tr class="source-spacer">` rows whose height
is arithmetic: row count times `sourceRowHeight() || 18`. The fill record `{path, rowStarts, build}` goes into
a module-level `sourceFill`.

`scheduleSourceFill()` then drains the spacers on a 16ms `setTimeout`, one `chunkRows` slice per tick, via
`expandSourceSpacer(spacer, limit)`, which replaces part of a spacer with real rows and shrinks or removes
what is left. It fills from the *end* of a leading spacer and the *start* of a trailing one, so new rows
always appear next to rows already on screen and the viewport does not move. When no spacer remains,
`sourceRowsCompleted(path)` re-runs the three things that decorate rows and had only seen the first window —
`renderSourceComments()`, `refreshSourceBlamePaint(path)`, `refreshSourceDiagnostics(path)`, each in a
swallowing `try/catch`, and only if `#source-viewer`'s `dataset.openPath` is still that file.
`flushSourceRows()` is the escape hatch: it expands every outstanding spacer synchronously, so a caller that
needs a row which may not be built yet gets exactly today's behaviour. The other file in the change,
`src/viewer/17-file-find.js` (+1 line, reading order names `sourceFindRow`), is where that hatch is
presumably called; I was not shown it.

Three of the comments are not about speed but about the bundle, and they are the part a merger should not
"clean up": `sourceProgressiveLimits` is a *function* rather than module-level constants, and `sourceFill` /
`sourceFillTimer` are `var` with *no* initialiser, because this file is one slice of a concatenated bundle and
a session restored into the source view renders a table during script load — before statements here have run.
`let` would throw, `var x = null` would run its assignment after that render and wipe the fill. The 16ms timer
is a `setTimeout` and not rAF for the same reason: an rAF requested during load never fired under jsdom. The
stated motive is in the header: painting is 85–93% of what a reviewer waits through when following a
definition (30k lines = 782ms end to end, of which the language server was 62ms).

## 2. What might break

1. **Collapsed `block` folds lose their interior rows.** `renderSourceTable`, the new `rowStarts` walk:
   `rowStarts.push(index); const fold = foldAt.get(index); if (fold) index = fold.end;`. The two deleted lines
   (old 812–813, `index = fold.end; continue;`) sat *inside* the `if (fold?.kind === 'imports')` branch, so
   the old loop skipped ahead only for an imports fold; a `block` fold emitted its start row with a fold
   button and then kept emitting every line inside the block. The new walk skips for *any* fold kind, so a
   block fold's lines are never built at all. You would see: expanding a collapsed block shows nothing
   because the rows are not in the DOM; search and ⌘F find no hits inside a folded block; a comment or blame
   line anchored inside it disappears; `data-line-index` skips a range. This one does not need a big file —
   the one-shot return (`build(0, rowStarts.length)`) walks the same `rowStarts`, so it fires at any size.

2. **Everything that reads rows out of the DOM except `sourceFindRow` now sees ~400 rows plus spacers.** The
   change is two files and the second is one line, and the only general repair is
   `sourceRowsCompleted`, which re-runs exactly three decorators. Any other consumer that queries
   `#source-body` for `.source-row` / `[data-line-index]` — select-all and copy, caret stepping past the
   window, fold toggling, a row lookup by line number, anything that counts rows — is unflushed on a file over
   `minRows: 2000`. You would see: ⌘A/copy yielding only the painted window; a step or jump to a line below
   the window landing on nothing or on the spacer; a comment card for a line far down the file with no row to
   attach to until the fill finishes. The existence of `sourceRowsCompleted` is the author's own evidence that
   this class of bug is real; I can see one consumer given the flush and no way to know how many there are.

3. **The retained closure paints later rows from render-time state.** `rowHtml` reads `cursor`
   (`viewerCursor` at render time), `changedSet`, `normalizedQuery` and `lines`, and `sourceFill.build` keeps
   that closure alive for the whole fill. Rows that land 16ms — or seconds — later carry the caret and search
   state as it was when the render ran. You would see, in a file over 2000 rows: after moving the caret, a
   second `cursor-line` / `symbol-target` highlight appearing as lower chunks arrive, or the old caret
   highlight coming back on the line you left; likewise a `search-hit` or `changed-line` class that was
   cleared in the DOM reappearing in newly-filled rows.

4. **The spacer height is arithmetic, and the no-shift promise rests on it.** `expandSourceSpacer` recomputes
   the leftover spacer as `(rest[1] - rest[0]) * (sourceRowHeight() || 18)`. That assumes every visual row is
   that exact height, but a collapsed fold row carries `sourceFoldButtonHtml(...)` and an imports row renders
   a `1–40` range in the gutter; and the `|| 18` fallback means a zero or pre-layout measurement is swallowed
   silently rather than noticed. You would see the scrollbar and the content jump each time a chunk lands and
   the line you were reading move under you — the exact symptom the header comment claims is impossible.

5. **An abandoned fill is permanent.** `flushSourceRows` runs
   `while ((spacer = body.querySelector('.source-spacer')) && guard++ < 500) expandSourceSpacer(spacer, 0);`
   and then clears `sourceFill` and calls `sourceRowsCompleted(filled)` unconditionally — without checking
   that the spacers are actually gone — and never clears `sourceFillTimer`. If any `expandSourceSpacer` call
   returns `false` without removing its spacer (the `!parent` branch, or `!sourceFill` after a reentrant
   render), the guard trips and the fill record that was the only way to build those rows is thrown away. You
   would see a permanent grey band in the middle of a file, with comments and blame painted as if the file
   were complete.

## 3. What I could not determine

- **`src/viewer/17-file-find.js` (+1) I never saw.** The reading order says `sourceFindRow` and "all 2 callers
  changed with it", so I am guessing the added line is a `flushSourceRows()` before a row lookup. I could not
  confirm that, nor which two callers, nor whether a find that *fails* to locate a row now flushes a whole
  30k-line file as a side effect of a keystroke.
- **The remaining ~22 changed lines of `11-render-http.js`.** My transcript stops mid-binary-search at line
  964. I never saw where the window bounds are computed, where `sourceRowSpacerHtml` is actually called and
  with what height, whether `scheduleSourceFill()` is in fact invoked from the render (its own comment says it
  is), or whether `sourceFill` is assigned before or after the HTML is handed back to the caller.
- **Who calls `renderSourceTable`, and whether the returned HTML always ends up in `#source-body`.** The new
  design has a side effect (`sourceFill`) that the string return value does not carry, and every spacer
  operation finds its target by `document.getElementById('source-body')` without re-checking the path, while
  `sourceRowsCompleted` does check it. A caller that renders a table for anything other than the open viewer —
  measuring, printing, a second pane — would leave a fill pointed at a table that is not on screen. I wanted
  find-usages on `renderSourceTable`, `sourceFill`, `.source-row`, `data-line-index` and `sourceRowHeight`.
- **What a `block` fold used to render.** Risk 1 hinges on it. I could not read `sourceFoldRanges`, so I do
  not know whether block folds are emitted only when collapsed, nor how the interior rows were hidden before
  (CSS or script). Confirming or killing that risk needs that one function and the fold-expand handler.
- **Whether `sourceRowHeight()` can return 0 or a stale value**, and what the real height of an imports/fold
  row is. Both decide risk 4, and neither is visible.
- **Anything a run would tell me.** No test results, no diagnostics, no commit message or PR text. In
  particular I have no idea whether anything exercises a file over 2000 rows, a fold inside the unfilled
  region, copy/select-all mid-fill, or a caret move while a fill is outstanding — and under jsdom a 16ms timer
  that nobody advances would make an untested fill look complete.
- **Whether the three constants were tuned against the measurements quoted beside them.** The comments cite
  782ms/62ms at 30k lines, 74ms at 1k and ~4.5ms per 1000 lines for tokenizing, but `minRows: 2000`,
  `windowRows: 400` and `chunkRows: 2000` are asserted, not derived, and I cannot re-measure.
- **Why generic source-table rendering lives in a slice called `11-render-http.js`.** The file's own comments
  say load order between slices is load-bearing, so whether this machinery is in the right slice (and whether
  `sourceRowHeight`, `renderSourceComments`, `refreshSourceBlamePaint` come from earlier or later ones) is a
  question I could not even frame properly without the slice list.
- **The search path is exempt by design** (`if (normalizedQuery || rowStarts.length < limits.minRows)` returns
  the whole table). So typing in the find field in a 30k-line file still pays the full render per keystroke. I
  could not tell whether that is a known trade-off or an oversight, and whether search re-renders per
  keystroke at all.
