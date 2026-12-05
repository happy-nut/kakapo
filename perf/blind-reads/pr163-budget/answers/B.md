# Reader B — pr163-budget

**1. What this change does.**

One file, `src/analysis-index.ts`. It does two things at once, and they are worth separating when you read it.

The first is a de-duplication. The per-file symbol scan — normalise the path, skip documents, record the
file's text, split lines, `maskNonCode`, then walk the lines calling `declarationFromLine` while tracking
Python class nesting and `enum` bodies — is lifted out of a builder's loop into a new top-level
`indexOneFile(file, sink)`. The three accumulators it used to close over are named as a type, `IndexSink`
(`fileMap`, `definitions`, `symbols`), built by `emptySink()` and converted to the public shape by
`asRegexIndex(sink)`, which is where `new CodeLines(sink.fileMap)` gets constructed. Both builders are now
three lines each: `buildRegexSymbolIndex` is `emptySink` / loop / `asRegexIndex`, and
`buildRegexSymbolIndexChunked` is the same with a yield in the loop. The declared intent is that the
synchronous and the chunked builder can no longer drift apart, because there is only one scan left.

The second is a policy change in `buildRegexSymbolIndexChunked`, and it is the part that changes runtime
behaviour. The function takes a new `budget = 128 * 1024` parameter and accumulates `pending +=
file.content.length` after each file, yielding with `await new Promise(setImmediate)` and resetting
`pending` whenever it crosses the budget. The long comment above it is the argument for it: the scan is
~1,900 ms of pure CPU on a 3,000-file repository, it runs in the main process, so it stalls IPC and the
window for that whole block; chunking does not reduce the total (1,832 ms synchronous versus 1,769 ms
chunked) and is not meant to, it reduces the longest single stall. The budget is in size rather than file
count specifically because counting files put a 2 MB file in a chunk with seven neighbours, which was
exactly the 136 ms and 98 ms stalls that survived the first attempt. The comment is explicit that one file
cannot be split, so a file at the `MAX_INDEX_FILE_BYTES` ceiling is the floor on the worst stall, and it
records that a sampling timer reported the synchronous version's worst stall as 0 ms because the sampler
never gets to run during the block it is measuring.

For the merger: the refactor is a readability win and the chunking rationale is sound and unusually well
documented. The things to look at are the unit the budget is counted in, and whether the one surviving scan
is really what both callers used to have.

**2. What might break.**

1. **The budget is counted in UTF-16 code units, not bytes** — `src/analysis-index.ts`,
   `buildRegexSymbolIndexChunked`, line 254 `pending += file.content.length`. Everything else in this file
   measures bytes: the loader twenty lines down uses `Buffer.byteLength(content, "utf8")` against
   `MAX_INDEX_FILE_BYTES`, and the comment's own argument ("the budget is in BYTES", "a single file at the
   `MAX_INDEX_FILE_BYTES` ceiling is the floor on this") ties the budget to that ceiling. `String#length`
   undercounts UTF-8 by up to 3× for CJK/Korean text and by 2× for anything above the BMP. On a repository
   with heavy non-ASCII comments or string literals, a nominal 128 KiB chunk is up to ~380 KiB of actual
   file content, and the floor argument no longer holds, because the two quantities are not comparable.
   What you would see: the freeze this change exists to remove still happens — a few hundred milliseconds
   of dead window and unanswered IPC while a project index builds — and it happens worst on exactly the
   repositories least like the ASCII one that was measured, so the measurement in the comment would keep
   looking correct. Either the unit is wrong or the comment and the floor claim are; one of the two has to
   change.

2. **Only one of the two old scans is on screen, and it is not the one that runs** —
   `buildRegexSymbolIndexChunked`, line 253 `indexOneFile(file, sink)`. The deletions carry old line
   numbers 180–211, a single contiguous loop body, and the chunked function's own former body never appears
   as removed text. So the diff proves `indexOneFile` matches one former copy and asserts nothing about the
   other. Line 306 shows the project's real entry point calling `buildRegexSymbolIndexChunked`, not the
   synchronous export, so if the two copies had drifted in any detail — the `documentPath` skip, the enum
   `;` terminator, the Python `container`/`method` rewrite — the behaviour change lands in the path users
   hit, while any test that exercises the still-exported synchronous `buildRegexSymbolIndex` stays green.
   What you would see: go-to-declaration, find-usages or quick-open quietly answering differently for one
   language — a Java or Kotlin enum's members coming back as the wrong `symbolKind`, or a Python method
   losing its `container` and showing as a bare function — with a passing suite.

3. **`asRegexIndex` publishes the sink's live collections, and the same `Map` instance twice** — lines
   222–223: `files: sink.fileMap` and `new CodeLines(sink.fileMap)`, plus `symbols: sink.symbols` and
   `definitions: sink.definitions` by reference. Nothing is copied, and one `Map` is now reachable both as
   `index.files` and as whatever `CodeLines` holds internally. Within a single build that is harmless,
   because the sink is local. It stops being harmless the moment anything mutates `index.files` after the
   build — an incremental update for an edited file is the obvious candidate — because `CodeLines` then
   either re-derives (fine, per the comment on line 193) or serves what it already derived (not fine).
   What you would see: after editing a file, ⌘B or a usages list jumping to a line number computed from
   the pre-edit text, i.e. the caret landing a few lines off the symbol, with no error anywhere.

4. **The synchronous builder is still exported and still unbounded** — `buildRegexSymbolIndex`, lines
   225–229. The change bounds the stall only for callers that go through the chunked function. If any other
   caller (a different window path, a rebuild on worktree switch, an IPC handler) still calls the
   synchronous one, it keeps the full ~1,832 ms main-process block, and the comment documenting the problem
   sits above the other function where nobody reading that call site will see it. What you would see: the
   same two-second freeze, reproducible from one entry point and not from another, which reads as
   intermittent.

5. **No measured worst stall for the policy that shipped** — same function, the comment at lines 231–248.
   The numbers given are totals (1,832 / 1,769 ms) and the two worst stalls of the *rejected* file-count
   policy (136 / 98 ms). There is no post-change worst-stall figure for the byte budget, and the comment
   itself says the instrument that would have produced one reads 0 ms during a synchronous block. So 128 KiB
   is an unvalidated default: the claim that the worst stall is now one `MAX_INDEX_FILE_BYTES` file is
   derived, not observed. What you would see: a visible freeze when indexing reaches a minified bundle, a
   generated file or a large JSON fixture, with everyone believing that case was already accounted for.

**3. What you could not determine.**

- **The former chunked body, and the old chunk policy.** The signature on line 249 is painted as an
  addition, so there was a previous signature with a previous parameter and default, and I never see it. I
  cannot say whether `budget = 128 * 1024` replaces a file count, a line count or a different byte figure,
  whether any caller used to pass an argument, or how much more or less often the index yields now than it
  did last week. That single fact decides how I rank risks 1 and 5.
- **The diff paint is lossy, and I can prove it.** The removals run 180, 183, 185–188, 190–194, 196–211 —
  old lines 181, 182, 184, 189 and 195 appear neither as removed nor as context, yet their new counterparts
  (`documentPath` guard, `fileMap.set`, `maskNonCode`, `let enumIndent = -1`, the Python `@` guard) are
  painted as additions. The badge says −37 and I can count only 27 removed lines plus 10 modified ones, so
  the window is folding each modified line's old side away. I therefore cannot assert that `indexOneFile`
  is line-for-line what it replaced, only that it is close.
- **`MAX_INDEX_FILE_BYTES`.** It is declared in this same file, above my window. The comment's entire floor
  argument is stated in terms of it and I do not know its value, so I cannot say whether the floor is 1 MB
  of scanning or 10.
- **Whether `CodeLines` copies the `Map` it is handed and whether it caches per file.** Risk 3 is either
  real or nothing depending on this, and it is one declaration I was not shown.
- **Callers.** The reading order tells me `IndexSink` has no in-project caller, which is expected for a
  type introduced in this commit; it says nothing about `buildRegexSymbolIndex`. Find-usages on that
  symbol would have settled risk 4 in one keystroke and I had neither it nor a language server.
- **The contracts of `documentPath`, `maskNonCode` and `declarationFromLine`.** In particular whether
  `declarationFromLine` returns a fresh record on every branch: lines 163–170 construct a literal in the
  branch I can see, but the branches above are off-screen, and `definitions` and `symbols` share the same
  object while the Python branch mutates `container` and `symbolKind` in place. A cached or reused record
  would make that aliasing a real defect rather than an ordinary one.
- **Any evidence at all that the refactor preserves behaviour.** The changed-file list has one entry and no
  test file; the reading order says there are no changed test names for this file. Nothing on screen
  distinguishes "the scan is identical" from "the scan is nearly identical", and I could not run the suite,
  the app, the type-checker or a language server, so I have no diagnostics and no test result.
- **The provenance of the measurements.** They are prose in a comment, by the author, with no run count,
  no variance, no profile and no bench output — and the comment itself reports that one of the instruments
  used was returning a wrong answer. I could not re-run anything to check them, and the repository and
  machine they came from are not named.
