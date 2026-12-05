# Reader A — pr163

## 1. What this change does

It splits the regex symbol indexer into a per-file step and two drivers, then makes the project-wide build
stop blocking the event loop.

The per-file body of `buildRegexSymbolIndex` is lifted out verbatim into `indexOneFile(file, sink)`. `sink`
is a new `IndexSink` record holding the three accumulators that used to be locals of the loop
(`fileMap`, `definitions`, `symbols`); `emptySink()` makes one and `asRegexIndex(sink)` turns one into the
`RegexIndex` the module returns, including the `new CodeLines(sink.fileMap)` that was previously built
inline at the return. `buildRegexSymbolIndex` is now three lines over that helper and keeps its old
signature and semantics.

The point of the extraction is the second driver. `buildRegexSymbolIndexChunked(files, budget = 128 * 1024)`
does the same work and `await`s `setImmediate` whenever the accumulated `file.content.length` since the last
yield reaches `budget`, resetting the counter. It is `async`, so its result is a `Promise<RegexIndex>`. The
one call site changed in this diff is the ripgrep-driven project builder at line 306, which already read
files in batches with its own `setImmediate` yields and now also yields through the scan. The header comment
carries the measurement that motivates it: on a 3,000-file repository the scan was ~1,900 ms in one
synchronous block in the main process, so it stalled IPC and the window for that whole time; chunking does
not make the total faster (1,832 ms synchronous versus 1,769 ms chunked) and is not meant to, it only
shortens the longest single stall. The comment also records why the budget counts content size rather than
files: a file budget once put a 2 MB file in one uninterrupted chunk with seven neighbours, which was the
two worst residual stalls (136 ms, 98 ms).

For the merger: I read the extracted body line by line against the removed lines and it is identical, down
to the per-file `enumIndent` and `pythonClasses` state and the `continue` that became a `return`. So the
risk in this change is not in the refactor, it is in what making the scan interruptible now allows, and in
the budget arithmetic that is new code.

## 2. What might break

1. **The index can now be built across an interruption, and nothing here notices.**
   `buildRegexSymbolIndexChunked` — the `await new Promise(resolveChunk => setImmediate(resolveChunk))` at
   line 257. The scan used to be one atomic block: once reading finished, the index was produced with no
   window for anything else to run. It now gives the main process ~1.8 s worth of yields in which a file
   watcher event, a branch or worktree switch, or a second build request can arrive. This function takes no
   cancellation token and no generation counter, and its caller's `return` at line 306 cannot refuse a
   result either, so a build started before an invalidation runs to completion and hands back an index of
   the pre-invalidation text. What someone would see: right after startup or a revision switch, symbol
   navigation answers from the older text — a jump landing a few lines off, or a symbol that no longer
   exists still being offered — until something forces another rebuild. Two overlapping builds would also
   hold two full sinks and two copies of every file's content at once.

2. **The budget is charged for files the indexer skipped.**
   `buildRegexSymbolIndexChunked`, the loop body at lines 253–257: `pending += file.content.length` runs
   unconditionally, but `indexOneFile` returns at line 184 without doing any work when `documentPath(path)`
   is true. Those files cost nothing to scan and still advance the counter, so a run of large documents
   forces yields that buy no stall reduction, and the code files that follow them keep bunching into one
   chunk because the counter was spent on documents. What someone would see: on a document-heavy tree the
   full project index takes visibly longer to become ready than the ~1,769 ms the comment advertises
   (hundreds of extra event-loop hops, each letting other queued main-process work run first), while the
   remaining stalls are no shorter than they were.

3. **The budget is not in bytes, and the floor the comment claims does not hold.**
   Same loop, `pending += file.content.length`. The comment at lines 242–245 reasons entirely in bytes and
   names `MAX_INDEX_FILE_BYTES` as "the floor on this", but `String.prototype.length` is UTF-16 code units.
   For UTF-8 sources with CJK or Korean comments and literals the two differ by up to about 3x, so a file
   at the byte ceiling counts as a fraction of its size here and can be packed with neighbours into exactly
   the uninterrupted chunk the byte budget was introduced to prevent. What someone would see: on a
   repository with non-ASCII sources the worst remaining stall during indexing is several times the 136 ms
   the comment reports, i.e. a visible hitch of a few hundred milliseconds, on the repositories where the
   guarantee was supposed to apply. (If scan cost actually tracks characters rather than bytes, then the
   code is the right measure and the comment is the defect — either way one of the two is wrong, and the
   stated per-file floor is wrong.)

4. **Only one of the two builders was moved, and the synchronous one is still exported.**
   `buildRegexSymbolIndex` at line 225 keeps its `export` and its synchronous body; the single call site
   changed in this diff is line 306. Any other caller — a first-window build, a worktree switch, a
   renderer-side rebuild, a test harness — keeps the whole 1,832 ms block. What someone would see: the
   two-second freeze described in the comment is still reproducible in whatever flow uses the synchronous
   entry point, while the change reads as if the freeze were fixed.

## 3. What you could not determine

- **Who calls `buildRegexSymbolIndex`.** It stays exported and only one call site is in this diff. With no
  usages, no symbol index and no untouched files in the material, I cannot count the remaining callers or
  tell whether the one that produced the user-visible freeze is the one that was switched. This is the
  single thing I would check first with a tool.
- **Whether anything guards against two concurrent builds, or invalidates a build in flight.** The caller
  that changed (lines 263–307) is only partly visible and whatever cache or generation counter wraps it is
  not here at all, so risk 1 is a hazard I can locate but not confirm.
- **Whether any caller passes `budget` explicitly, and what happens at 0.** `pending >= budget` is true
  after every file when `budget` is 0 or negative, so a caller passing 0 to mean "do not chunk" would get
  the maximum number of yields. Nothing here shows whether such a caller exists, and the parameter is
  neither clamped nor documented.
- **What `documentPath` matches**, which decides whether risk 2 is noise or most of a tree. It is defined in
  the folded region above line 168.
- **`MAX_INDEX_FILE_BYTES`** — named in the new comment, defined somewhere not shown. I cannot check
  whether it is a real byte count, so I cannot settle the unit mismatch in risk 3 from this material.
- **Whether `maskNonCode` always returns one entry per line of `content.split(/\r?\n/)`.** `indexOneFile`
  indexes `masked[lineIndex]` by the `lines` index and calls `.trim()` on it, which throws on a short
  array. The coupling is unchanged from the base revision, so it is not this change's bug, but I could not
  verify it holds.
- **Whether the two builders are asserted to produce identical indexes.** There are no test results and no
  run of anything here; the only evidence that the extraction is faithful is my own line-by-line comparison
  of the added block against the removed one.
- **Whether the measurements in the comment are reproducible.** No bench output, no base revision label and
  no commit message, so the 1,900 ms / 1,832 ms / 1,769 ms / 136 ms / 98 ms figures are claims I read rather
  than numbers I checked.
- **Whether anything observes the index while it is being built.** The sink is local and only published at
  the return, so nothing in this file leaks partial state, but `asRegexIndex` does hand out the sink's own
  `Map` and array by reference, and I cannot see whether any progress or state event reports on a build now
  that it spans multiple ticks.
