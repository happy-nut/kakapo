# pr136-budget — reader A

## 1. What this change does

It makes the source viewer paint a big file in pieces instead of all at once, so that following a
definition into a large file stops blocking on DOM construction. The stated motivation is measured and
sits in the diff itself: painting is 85-93% of the wait on a follow-definition, a 30k-line destination
took 782ms end to end, and only 62ms of that was the language server.

The machinery is all in `src/viewer/11-render-http.js`, inside and around `renderSourceTable(file, query)`.
That function used to build one `<tr>` per line in a single loop and return the whole table. It is now split
into three pieces: a `rowStarts` array with one entry per *visual* row (a collapsed fold counts as one row),
a `rowHtml(index)` closure holding the old loop body unchanged, and a `build(fromRow, toRow)` that
concatenates a range of them. `sourceProgressiveLimits()` returns the three numbers that drive it:
`minRows: 2000`, `windowRows: 400`, `chunkRows: 2000`.

Two paths come out of that. A search query, or a file under 2000 visual rows, renders in one shot exactly as
before, and leaves no fill outstanding. Anything larger renders a 400-row window around the caret and stands
`<tr class="source-spacer">` elements, with an explicit pixel height, in for the rows that were not built.
`scheduleSourceFill()` then runs a 16ms `setTimeout` chain that calls `expandSourceSpacer(spacer, chunkRows)`
to turn one spacer into real rows per tick, and `flushSourceRows()` does the whole remainder synchronously for
any caller that needs a row right now. When the last spacer is gone, `sourceRowsCompleted(path)` re-runs the
three things that decorate rows and had only seen the window: `renderSourceComments()`,
`refreshSourceBlamePaint(path)`, `refreshSourceDiagnostics(path)`.

Two deliberate shapes are worth flagging to whoever merges it, because both are written up as hazards already
paid for. `sourceProgressiveLimits` is a function and not module constants, and `sourceFill` / `sourceFillTimer`
are `var` with no initialiser, because this file is one slice of a concatenated bundle and a restored session
renders a table during script load, before this slice's statements run. Function declarations hoist; a `let`
would throw and a `= null` would wipe a fill that had just been set up.

The second file, `src/viewer/17-file-find.js`, is one added line in `sourceFindRow`, and I was not shown it.
Given the design, I read it as the `flushSourceRows()` call that makes find-by-line work before the rows
exist. That is an inference from the reading order and the comment, not something I saw.

## 2. What might break

1. **A row reader that was never taught to call `flushSourceRows()`.** The whole design rests on one sentence
   in the comment at `11-render-http.js:780-782`: "Anything that needs a row that has not been built yet calls
   flushSourceRows() first." In 150 changed lines I was shown **zero** call sites of it, and the only one the
   material even hints at is `sourceFindRow` in `17-file-find.js`, which I could not see. Every other consumer
   that reads `<tr>` elements out of `#source-body` now silently sees ~400 rows plus two spacers instead of the
   file. What you would see: select-all and copy on a 30k-line file yields a few hundred lines; a jump to a line
   outside the window does nothing or parks the caret on a spacer; a search or hunk step past the window finds
   nothing; the blame gutter is blank for most of the file.

2. **Collapsed block folds lose their inner rows, in every file, not just big ones.** The new `rowStarts` walk
   in `renderSourceTable` does `const fold = foldAt.get(index); if (fold) index = fold.end;` for *any* fold. The
   deleted lines (old 812-813, `index = fold.end; continue;`) sat inside the `fold?.kind === 'imports'` branch,
   so the old code skipped ahead only for an imports fold, and a `kind === 'block'` fold fell through and still
   emitted every line inside it as a `source-block-folded` row. Those rows are now never built, and the one-shot
   path calls `build(0, rowStarts.length)` too, so small files change behaviour as well. What you would see:
   expanding a collapsed block shows nothing or an empty gap; a comment, caret or search hit on a line inside a
   collapsed block cannot be found; the line count of the table no longer matches the file.

3. **The view lurches while a big file fills in.** `expandSourceSpacer` keeps the page from shifting only if a
   spacer's height equals the height of the rows that replace it, exactly. It computes that as
   `(rest[1] - rest[0]) * (sourceRowHeight() || 18)`. The `|| 18` fallback says `sourceRowHeight()` can come
   back falsy, and the premise stated at lines 777-778, that source rows are a fixed monospace height, is false
   for any row that is not one line tall: a wrapped long line, or the imports fold row that carries a fold
   button and a range in the number cell. A 1px error across a 2000-row chunk is a 2000px jump. What you would
   see: right after following a definition the caret scrolls off screen, or the file jerks up and down every
   16ms until it finishes.

4. **A blank band below the caret, because the fill runs in the wrong direction.** Both the chunk timer and
   `flushSourceRows` take `body.querySelector('.source-spacer')`, which is the *first* spacer in document
   order. With a caret mid-file there are two, and the leading one is above the window, so everything before
   the caret is built before anything after it, and nothing in what I was shown expands the spacer the reader
   is actually scrolling into. The chunk is also sized larger than the frame it is scheduled on: 2000 rows
   with highlighting is well over 16ms by this file's own measured ~4.5ms/1000 lines. What you would see:
   scroll down immediately after landing on a definition and get an empty band with no line numbers, for a
   few hundred milliseconds on a fast machine and longer on a slow one.

5. **Nothing ties an outstanding fill to the file it belongs to.** `sourceFill` is one module-level slot.
   `expandSourceSpacer` and the timer body use `sourceFill.build` without ever comparing `sourceFill.path` to
   `#source-viewer`'s `dataset.openPath`; only `sourceRowsCompleted` makes that check. `flushSourceRows` clears
   `sourceFill` but leaves `sourceFillTimer` pending. And `if (!spacer) { sourceFill = undefined; return; }` in
   the timer exits without calling `sourceRowsCompleted`. What you would see: lines and line numbers from the
   file you just left appearing inside the file you just opened, if a render and its `innerHTML` assignment are
   ever separated by a task; or review comments, blame and diagnostics never painted at all on a big file,
   with no console error, because `sourceRowsCompleted` wraps all three in empty `catch (e) {}`.

## 3. What I could not determine

- **Every call site of `flushSourceRows()`.** I saw the function and not one caller. That is the single
  assumption the whole change depends on, and this material cannot confirm or refute it. Risk 1 is entirely
  about a thing I was unable to check.
- **The rest of `11-render-http.js`.** My budget cut off mid-statement at line 964, inside the caret binary
  search (`while (lo < hi)` with no body shown). I never saw where the 400-row window and the spacers are
  actually emitted, whether the window is clamped to the ends of the file, where `scheduleSourceFill()` is
  first called, or how `windowRows: 400` is consumed. 22 of the 172 changed lines I never saw at all.
- **All of `src/viewer/17-file-find.js`**, including its one changed line and `sourceFindRow` itself. My read
  of it as a flush call is a guess from the reading order's "all 2 callers changed with it".
- **`sourceRowHeight()`**: what it measures, when it returns falsy (the `|| 18` says it can), and whether any
  row can be taller than one line. Wrapping is a CSS question and I have no CSS.
- **`sourceFoldRanges` and the fold expand handler.** Whether `sourceFoldRanges` returns only collapsed folds,
  and whether expanding a block fold toggles a class over rows that must already exist or triggers a re-render.
  That one fact decides whether risk 2 is a bug or a correct simplification, and it is not in front of me.
- **The callers of `renderSourceTable`**, and whether `body.innerHTML = renderSourceTable(...)` is always
  assigned in the same task as the render. That decides whether risk 5 is reachable.
- **Whether `renderSourceComments`, `refreshSourceBlamePaint` and `refreshSourceDiagnostics` are idempotent**
  and whether they enumerate rows. They are now called a second time on the same open file, and any failure is
  swallowed.
- **Whether anything expands the spacer under the viewport on scroll.** I saw no scroll handler, which may well
  be below my cut.
- **Any evidence outside the author's prose.** The reading order says "no changed test names" for both files.
  I have no test results, no diagnostics, no run of the app, and no way to reproduce the 782ms, 62ms, 74ms,
  ~4.5ms/1000 or 85-93% numbers, or to check that 2000 / 400 / 2000 are the values those measurements chose.
- **The commit message, PR text, author and history of these lines**, so I cannot tell whether the block-fold
  change in risk 2 was intended or fell out of the refactor.
