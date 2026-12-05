**1. What this change does.**

One file, and it does two separable things that happen to be in the same diff.

The first is a pure extraction. The body of `buildRegexSymbolIndex`'s per-file loop — path normalisation, the
`documentPath` skip, the line split, `maskNonCode`, the Python class stack, the `enumIndent` tracking, the
`declarationFromLine` call and the three writes into `fileMap`/`definitions`/`symbols` — moves out whole into
a new `indexOneFile(file, sink)`. The three accumulators it used to close over are named as a type,
`IndexSink`, built by `emptySink()` and converted at the end by `asRegexIndex()`, which is the old return
expression (`{ files, codeLines: new CodeLines(fileMap), definitions, symbols }`) given a name. Read line for
line, the moved code is identical except that the file-level `continue` becomes a `return`, which is the same
thing in the new shape. `buildRegexSymbolIndex` is now three lines and still exported with the same
signature, so for its callers this half is a no-op.

The second is the actual change in behaviour: a new exported `buildRegexSymbolIndexChunked(files, budget =
128 * 1024)` that walks the same files through the same `indexOneFile` but accumulates `file.content.length`
in `pending` and, each time that reaches `budget`, zeroes it and awaits a `setImmediate`. Same result object,
built in slices with the event loop allowed to run between them. The one caller in this file — the function
that lists project files with ripgrep and reads them in batches — is repointed from the synchronous builder
to the chunked one.

The long comment above it is the argument for merging it, and it is worth reading before you do: the scan is
~1,900 ms of pure CPU for a 3,000-file repository in the main process, so the old code stalled IPC and the
window for that whole duration in one block. Chunking is not claimed to be faster (1,832 ms synchronous vs
1,769 ms chunked, which is the same number twice); the claim is only that the longest single stall stops
being the whole run. The budget is in content length rather than file count deliberately, because counting
files put one 2 MB file in a chunk with seven neighbours.

So: a latency fix, not a throughput fix, with a behaviour-preserving refactor underneath it that makes the
two builders share one scanner instead of two copies.

**2. What might break.**

1. **The build stopped being atomic, and nothing in the diff replaces what that was guaranteeing.** In
   `buildRegexSymbolIndexChunked`, at the `await new Promise(resolveChunk => setImmediate(resolveChunk))`
   (line 257), the main process now runs other work ~1.8 s worth of times per build. Anything that was safe
   only because the scan could not be interrupted now has a window: a second build triggered while the first
   is mid-scan (a file-watch event, a second window, a worktree switch) interleaves with it, both finish, and
   the one that finishes last wins — which need not be the one started last. A query served during the window
   gets whatever the previous index was, or none. What you would see: right after opening or changing a
   project, go-to-declaration or find-usages answering "no definition" for a symbol that plainly exists, or
   jumping to a line it used to be on, and staying wrong until something rebuilds. Intermittent, timing-shaped,
   and it will not reproduce on a small repository because a small repository never crosses the budget.
2. **Only one of the two builders was moved, and the one the app now runs is the one least likely to be
   covered.** `buildRegexSymbolIndex` stays exported with its signature intact; exactly one call site (line
   306, inside this file) was switched. Any other caller — another entry point, a worker, a test harness —
   keeps the full synchronous stall, so "the two-second freeze is fixed" may be true of one path only. The
   mirror of that: everything the two builders share is `indexOneFile`, so a suite that calls
   `buildRegexSymbolIndex` fully covers the scanning and touches none of the new part — `pending`, the budget
   comparison, the yield, the interleaving. What you would see: a reviewer told the change is tested, and a
   freeze that persists on whichever path was not switched.
3. **`pending` can only break between files, so one oversized file reproduces most of the original stall.**
   At the `if (pending >= budget)` check (line 255), the whole of `indexOneFile` for the current file has
   already run. The comment concedes this and calls `MAX_INDEX_FILE_BYTES` the floor, but that floor is
   whatever that constant is, and it is not in this diff. A repository with one generated, bundled or minified
   file at that ceiling still gets a single stall of hundreds of milliseconds. What you would see: the freeze
   is mostly gone, except on the one repository that has a big generated file, where it is still visible and
   now looks like an unrelated bug.
4. **The budget's unit is not the unit the comment reasons in.** Line 254 adds `file.content.length`, which is
   UTF-16 code units; the comment directly above says the budget is in BYTES and argues from a 2 MB file. For
   ASCII these agree and 128 KiB is tuned for that; for CJK or emoji-heavy source, `.length` runs 2–3x under
   the byte count, so `pending` crosses the budget 2–3x later and each chunk carries proportionally more work
   than the number was chosen to allow. What you would see: the stalls this change was written to remove,
   still visible, on repositories whose source is not mostly ASCII — and a knob labelled in a unit it is not
   measured in, so the next person to tune it tunes the wrong thing.
5. **`asRegexIndex` is a `const` arrow that a hoisted function above it depends on.** `buildRegexSymbolIndex`
   (line 225) is a `function` declaration, so it exists before the module body runs; `asRegexIndex` (line 222)
   and its `const` binding do not. Any call to either builder during module evaluation — a top-level
   initialiser in a module that imports this one — now throws `Cannot access 'asRegexIndex' before
   initialization` where the old inline object literal could not fail. Unlikely, since nothing visible calls
   it that early, but it is a new failure mode introduced for no benefit; `emptySink` is a plain `function`
   and this one is not, for no stated reason.

**3. What you could not determine.**

- **Whether `buildRegexSymbolIndex` still has callers.** This is the question that decides risks 2 and 5 and
  I have no way to ask it: no find-usages, no symbol index, and the sync builder is exported so the callers
  need not be in this file. If it has none, it is dead weight kept alive and the suite is testing the function
  the app no longer runs; if it has several, the freeze is only half fixed.
- **Who holds the result of the function at line 263–307, and what it does while that promise is pending.**
  Risk 1 is entirely about that caller: whether a readiness flag is set before or after, whether a second
  build can start, whether queries during the build fall back to an older index or to nothing. The whole
  consumer side is off-screen.
- **The value of `MAX_INDEX_FILE_BYTES`, and where it is enforced.** The comment leans on it as the bound on
  the worst remaining stall, and it appears nowhere in the diff — I cannot tell whether the read path actually
  caps file size, or whether the comment is describing an intention.
- **Whether the two baseline numbers are the same measurement.** The comment says ~1,900 ms in one paragraph
  and 1,832 ms synchronous in the next. If those are one run, one of them is wrong; if they are two runs,
  nothing says which is the baseline that 1,769 ms is being compared against — and 1,832 vs 1,769 is chunked
  coming out *faster*, which chunking cannot do, so that pair is inside the noise and does not establish the
  "no slower" claim it is offered for.
- **What `CodeLines` does with the Map it is handed.** `asRegexIndex` passes `sink.fileMap` both as `files`
  and into `new CodeLines(...)`, the same instance, same as the base revision. Whether it snapshots or keeps
  a live reference does not matter while the sink is unreachable during the build, but it would matter if any
  caller ever holds a partially built sink, and I cannot see the class.
- **Whether `documentPath` skipping a file is meant to skip its budget accounting too.** `indexOneFile`
  returns early (line 184) but the caller still adds the file's full length to `pending` (line 254), so a run
  of skipped documents can spend yields on no work. Harmless as far as I can tell, but I cannot tell whether
  it is deliberate.
- **What the base revision's chunking behaviour was in the read phase.** Line 304's `setImmediate` is
  unchanged context, so reading already yielded; what I cannot see is whether anything downstream distinguished
  "yields while reading" from "never yields while scanning", which is the assumption this change retires.
