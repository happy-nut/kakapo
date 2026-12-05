# Reader B — pr136

## 1. What this change does

It makes the source view paint big files progressively instead of building the whole file's DOM up front.

Before, `renderSourceTable` (src/viewer/11-render-http.js) walked every line, pushed a `<tr>` string into a
`rows` array, and returned one table containing all of them. The rewrite splits that loop into three pieces:
`rowStarts`, an array with one entry per *visual* row (a collapsed fold is one entry, so this is the unit all
the window and spacer arithmetic is counted in); `rowHtml(index)`, the old loop body turned into a function
that returns a row's HTML instead of pushing it; and `build(fromRow, toRow)`, which concatenates a range of
them. Highlighting — the expensive part, per the comment, ~half the render cost — now only runs for rows
actually built.

Two paths come out of that. A search (`normalizedQuery` non-empty) or a file under `minRows: 2000` visual
rows renders in one shot exactly as before, and clears the fill state. Anything bigger paints a
`windowRows: 400` window centred on the caret — located by a binary search over `rowStarts` for the last row
whose start line is `<= cursor.lineIndex`, so a caret inside a collapsed fold lands on the fold row — and
emits `<tr class="source-spacer">` rows above and below it, with `height` set to the missing row count times
`sourceRowHeight() || 18`. The rest of the file is then recorded in a module-level `sourceFill = { path,
rowStarts, build }` and appended by `scheduleSourceFill`, a self-rescheduling 16ms `setTimeout` that calls
`expandSourceSpacer(spacer, chunkRows: 2000)` per tick. `expandSourceSpacer` replaces part of a spacer with
real rows, filling from the end of a leading spacer and the start of a trailing one so growth happens next to
what is on screen, and shrinks or removes the spacer. When the last spacer goes, `sourceRowsCompleted(path)`
re-runs `renderSourceComments`, `refreshSourceBlamePaint` and `refreshSourceDiagnostics`, because those
decorators ran against the window only.

The escape hatch is `flushSourceRows()`: it expands every remaining spacer synchronously (bounded by a
`guard` of 500), clears `sourceFill`, and runs the completion hook. The author's claim is that any consumer
needing an unbuilt row calls this first, so the worst case is the old behaviour. The second file is that
claim being honoured once: `sourceFindRow` in src/viewer/17-file-find.js gains a single
`flushSourceRows()` call before it queries `.source-row[data-line-index=...]`, because a match can be
anywhere in the file.

Three deliberate JS details are commented at length and are load-bearing: `sourceProgressiveLimits` is a
hoisted *function* rather than module constants, and `sourceFill`/`sourceFillTimer` are `var` declarations
*without* initialisers, because this file is one slice of a concatenated bundle and a restored session
renders a source table during script load — a `let` would throw, and `= null` would run after that render and
wipe the fill it set up. The chunk loop is a timer rather than `requestAnimationFrame` because an rAF asked
for during script load never fired under jsdom.

## 2. What might break

1. **Every other reader of `.source-row` that was not taught to flush** — src/viewer/11-render-http.js
   `renderSourceTable`'s big-file branch creates a table where most rows do not exist, and the only consumer
   taught about it is `sourceFindRow` in 17-file-find.js. The change itself shows that three more
   (`renderSourceComments`, `refreshSourceBlamePaint`, `refreshSourceDiagnostics`) had to be re-run, and
   nothing in the diff prevents a fourth. Anything that steps, counts or selects rows — caret/arrow movement
   at the window edge, go-to-line, select-all and copy, fold toggling, a peek or usage highlight on a line
   outside the window — now looks at ~400 rows out of 30,000. What you would see: in a large file, ⌘A/⌘C
   copies only the painted rows; arrow-down at the bottom of the window does nothing; jumping to line 20000
   silently fails or lands on the wrong line, for the ~250ms (30k lines) to seconds (very large files) the
   fill takes, and permanently if the fill is lost (see 3).

2. **The decorators now run twice, and once against a table containing spacers** —
   `sourceRowsCompleted` in 11-render-http.js calls `renderSourceComments`, `refreshSourceBlamePaint` and
   `refreshSourceDiagnostics` after the first window has already been decorated. If any of them appends
   rather than replaces, you see two copies of the same review comment card, or doubled blame cells, in files
   over 2000 rows only. If instead they drop anchors they cannot find, comments, blame and squiggles for
   unpainted lines are missing until the fill finishes. There is a second-order hazard in the same place:
   `expandSourceSpacer` decides its fill direction with
   `spacer.nextElementSibling.classList.contains('source-row')`, so a comment card `<tr>` inserted
   immediately after the leading spacer flips `leading` to false and the file fills top-down instead of
   outward from the caret — the rows just above the reader's caret become the last to appear.

3. **One global `sourceFill`/`sourceFillTimer`, and the timer never checks the path** —
   `scheduleSourceFill`'s callback and `expandSourceSpacer` in 11-render-http.js only check that
   `#source-body` and `sourceFill` exist; `sourceRowsCompleted` is the only place that compares
   `viewer.dataset.openPath` to the filled path. So a tick that lands between `renderSourceTable` returning
   and its HTML being inserted operates on the previous table: if that table still has a spacer, the new
   file's `build` output is spliced into the old DOM; if it has none, the callback hits
   `if (!spacer) { sourceFill = undefined; return; }` and discards the fill of the file that is about to
   appear. What you would see then is permanent: a big file showing its 400-row window with blank bands of
   exactly the right height above and below that never resolve — and `flushSourceRows` cannot repair it,
   because it returns early on `!sourceFill`. The same global makes `renderSourceTable` no longer a pure
   string builder: any second caller (a second pane, a measurement, a print or export path) silently takes
   over the visible file's fill.

4. **Spacer height is `sourceRowHeight() || 18` and is computed before the table is in the DOM** —
   11-render-http.js `renderSourceTable`, the `rowPx` line and `sourceRowSpacerHtml` calls, plus the height
   recomputation in `expandSourceSpacer`. If that measurement is zero, stale from the previous file, or
   wrong because of zoom, a font-size setting or a line that wraps to two lines, the error is multiplied by
   tens of thousands of rows. What you would see: a scrollbar whose thumb is the wrong size in a big file,
   "jump to end" landing hundreds of lines off, and the content visibly jumping while the file settles —
   which is exactly the invariant the header comment claims the change preserves.

5. **`flushSourceRows` is not "exactly today's behaviour"** — 11-render-http.js `flushSourceRows` and
   `expandSourceSpacer`. The old path was one `innerHTML` assignment; this one builds the HTML into a
   detached `<tbody>` and then does `rows.forEach(insertBefore)` — up to tens of thousands of individual
   insertions into the live table — and then synchronously re-runs comments, blame and diagnostics, all from
   inside a function named `sourceFindRow`. What you would see: the first ⌘F or find-next in a large file
   freezing for *longer* than before the change, and whatever `sourceFindRow` returns being a row that the
   decorators just re-rendered underneath the caller.

## 3. What you could not determine

- **Who else queries `#source-body` / `.source-row`.** This is the whole of risk 1 and I cannot answer it:
  no find-usages, no symbol index, and files the change did not touch are not in this material. I
  specifically wanted the call sites of caret movement, go-to-line, select-all/copy, fold toggling and the
  peek popup, and whether each one now calls `flushSourceRows`.
- **Where `renderSourceTable`'s return value is inserted, and whether the insertion is synchronous with the
  call.** The only insertion visible is `body.innerHTML = renderHttpTable(file)` at line 767, which is a
  different function. If the source-view caller is synchronous, risk 3's race cannot fire; if it awaits
  anything, it can. The diff cannot tell me.
- **Whether `renderSourceTable` has any caller other than the live source view** — a second pane, a
  measurement, an export. One such caller makes the global fill state wrong by construction.
- **What `sourceRowHeight()` measures, whether it can return 0, and whether a source row can wrap.** No CSS
  is in this material, and the fixed-height assumption is the load-bearing one.
- **Whether `renderSourceComments`, `refreshSourceBlamePaint` and `refreshSourceDiagnostics` are
  idempotent**, and whether they insert `<tr>` elements into the same tbody. That decides between the two
  symptoms in risk 2.
- **Whether `sourceFoldRanges` can return a `kind` other than `'imports'` or `'block'`.** The base advanced
  `index` only in those two branches; the new `rowStarts` walk advances past *any* fold
  (`if (fold) index = fold.end;`). With a third kind, those lines would now be swallowed.
- **Whether `scheduleSourceReveal` runs before or after the first fill tick, and whether it flushes.** The
  header comment names it as sharing the fixed-row-height assumption, but it is not in the diff. Related: I
  could not tell what happens when a big file is opened with no caret for it (`cursorRow` falls back to 0,
  window at the top) but the view is then scrolled to a restored position — that viewport would be inside a
  spacer, i.e. blank.
- **The rest of both files.** 139 lines of 11-render-http.js after the hunk and 304 of 17-file-find.js are
  folded away, including whatever emits `data-line-end`, which `sourceFindRow`'s fallback reads but neither
  branch of `rowHtml` writes (it writes `data-fold-end`). I could not tell whether that mismatch predates
  this change.
- **Any of the numbers.** 782ms, 62ms, 74ms at 1k lines, ~4.5ms/1000 lines, and the 2000/400/2000 limits are
  assertions in comments. No test results, no diagnostics, no run of anything is in this material, so I could
  neither reproduce them nor check that the 2000-row cliff is where single-shot rendering actually stops
  being fast.
- **Base revision, commit message and PR description.** I do not know whether the three hoisting hazards
  described in the comments were found in this change or inherited, nor whether a test covers the restored-
  session-during-script-load path that all three comments are about.
