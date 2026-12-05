# Reader A — pr163-budget

## 1. What this change does

One file, `src/analysis-index.ts`. Two things at once, and they should be read as two things.

The first is a de-duplication. The file had two exported builders for the regex symbol index — a synchronous
`buildRegexSymbolIndex(files)` and an async `buildRegexSymbolIndexChunked(files)` — and each carried its own
copy of the same per-file scanning loop: normalise the path, skip documents, stash the raw text in a file
map, split into lines, run `maskNonCode`, then walk the lines calling `declarationFromLine` while tracking
Python class indentation (to set `record.container` and promote `function` to `method`) and enum-body
indentation (to tell Java/Kotlin enum entries from members). That body is lifted out into
`indexOneFile(file, sink)`, with a new `IndexSink = { fileMap, definitions, symbols }` as the accumulator,
`emptySink()` to make one, and `asRegexIndex(sink)` to close it into the public `RegexIndex` by adding
`codeLines: new CodeLines(sink.fileMap)`. The loop's `continue` becomes the function's `return`. Both
builders shrink to a loop plus `asRegexIndex`. The synchronous one is now three lines.

The second is a behaviour change, and it is the one the title is about: the chunked builder's yield point
moves from a count of files to a count of content length. It accumulates `pending += file.content.length`
after each file and, once `pending >= budget` (default `128 * 1024`), resets `pending` and awaits a
`setImmediate` before continuing. The stated reason, in a new 18-line comment, is that this runs in the main
process, that the scan is ~1,900 ms of pure CPU on a 3,000-file repository, and that a file-count budget had
put one 2 MB file in the same uninterrupted chunk as seven neighbours — so the remaining worst stalls were
136 ms and 98 ms. The comment is explicit that chunking is not meant to be faster (1,832 ms synchronous vs
1,769 ms chunked) and that it cannot split a single file. The real loader at the bottom of the shown region
calls `buildRegexSymbolIndexChunked(files)` with the default budget.

So: a refactor with no intended behaviour change, carrying one intended behaviour change in the chunk
boundary. The window says nothing in the project calls `IndexSink`, so the blast radius is whatever calls
the two exported builders, and no test file in this change names this file.

## 2. What might break

1. **The budget is denominated in UTF-16 code units, not bytes** — `buildRegexSymbolIndexChunked`, the line
   `pending += file.content.length`. The comment says "The budget is in BYTES, not files", and the loader
   two functions down measures the same strings with `Buffer.byteLength(content, "utf8")` against
   `MAX_INDEX_FILE_BYTES`. `String.length` is not that: a CJK source file counts one unit per three UTF-8
   bytes, so a chunk can carry up to ~3× the intended work before it yields. What someone would see: on a
   repository whose sources are mostly non-ASCII, the window still stalls for several hundred milliseconds
   during index build, and the 136 ms worst-stall figure in the comment does not reproduce — while an
   ASCII repository of the same size on disk behaves exactly as advertised. It will look like a
   platform-specific or project-specific freeze, not like a unit bug.

2. **The stall this change set out to kill is still there, one file wide** — same function, the
   `if (pending >= budget)` branch, read together with the loader's `MAX_INDEX_FILE_BYTES` gate. A byte
   budget gives the 2 MB file its own chunk boundary; it does not make that file take less time. By the
   comment's own arithmetic (~1,900 ms for the 3,000-file scan) a 2 MB file is a few hundred milliseconds of
   uninterrupted main-process work, and the default budget of 128 KB is far below the per-file ceiling, so
   the ceiling is what actually bounds the worst case. What someone would see: a repository with one big
   generated, vendored or minified file still freezes the window noticeably on first index, and the bug
   report reads "you said you fixed this".

3. **Unifying two near-identical copies silently adopts one copy's behaviour at both call sites** —
   `indexOneFile`, versus the old bodies of `buildRegexSymbolIndex` and `buildRegexSymbolIndexChunked`. The
   painted diff does not let me check this: the deleted block carries old line numbers 180–211 but is
   interleaved with the *chunked* function's new lines 253–257, which means the two near-identical bodies
   got matched across functions and I am not being shown both originals. The lines in `indexOneFile` where a
   divergence would hide are the early `if (documentPath(path)) return;`, the `fileMap.set(path, file.content)`
   that follows it, and the Python block that sets `record.container` and rewrites `symbolKind` to `"method"`.
   What someone would see: a symbol that go-to-declaration or Quick Open used to resolve stops resolving (or
   markdown/doc files start contributing symbols), and the difference depends on which builder ran — tests
   that call the synchronous builder would disagree with the app, which calls the chunked one.

4. **`asRegexIndex` aliases one live Map into two fields** — `asRegexIndex`, the object literal
   `{ files: sink.fileMap, codeLines: new CodeLines(sink.fileMap), ... }`. The returned index exposes the
   sink's own Map as `files` and hands the same object to `CodeLines`, which the comment at the top of
   `indexOneFile` says re-derives masked content per file on demand. Any later mutation of `index.files` is
   therefore also a mutation of the `CodeLines` input, with whatever caching sits inside `CodeLines` deciding
   whether that is a refresh or a stale read. What someone would see: after a file's content changes in
   place, declarations resolve to the previous revision's line numbers, or masking (strings/comments) is
   applied from the old text.

5. **A pure refactor of this state machine, with no test touched** — `indexOneFile`, the `enumIndent` and
   `pythonClasses` tracking at lines 189–214. These are exactly the variables an extraction gets wrong:
   `enumIndent` is reset by `return`ing out of the function rather than by falling to the next loop
   iteration, and the `;`-terminates-entries rule and the `}`-closes-body rule now straddle a function
   boundary. The reading order's own note says no changed test names this file. What someone would see:
   Java/Kotlin enum members typed as entries (or the reverse), and Python top-level functions reported with
   a stale `container` from the previous file — subtle enough to survive a release.

## 3. What I could not determine

- **The two originals.** The single most important question — is `indexOneFile` a faithful merge of both old
  bodies, or of one of them — is the question this diff cannot answer, for the reason given in risk 3. I
  wanted the old file's `buildRegexSymbolIndex` body and the old `buildRegexSymbolIndexChunked` body side by
  side. A diff that paints each function against itself, or the two old copies diffed against each other,
  would settle it in a minute.
- **`MAX_INDEX_FILE_BYTES`.** Its value decides whether risk 2 is a real residual freeze or a non-issue, and
  whether 128 KB is a sane budget relative to it. It is referenced in the comment and used at line 297 and
  defined off-screen.
- **Who calls the exported builders.** `buildRegexSymbolIndex` (synchronous) survives with its signature
  intact, and I cannot see a single caller of it. If it is only reached from tests, risk 3 is a test-vs-app
  divergence; if it is reached from the main process on any path, the 1,832 ms block the comment describes
  is still live in the product and this change did not remove it. Find-usages on both exported names.
- **Whether the files handed to the chunked builder are always the gated ones.** The `MAX_INDEX_FILE_BYTES`
  and NUL checks I can see are in one loader. If any other producer builds `IndexedFile[]` — a symbol cache,
  a worktree refresh, an incremental update — a file above the ceiling reaches an unbounded chunk.
- **Whether the old loop body contained any control flow that does not survive translation to a function.**
  `continue` → `return` is correct; a `break`, a `labeled continue`, or a cap on total symbols would not be,
  and the deleted lines I am shown are incomplete (−37 claimed, fewer painted).
- **The measurements in the comment.** 152 ms, ~1,900 ms, 1,832 vs 1,769 ms, 136 ms and 98 ms are prose. I
  have no run of anything, no profile, and no name for the 3,000-file repository they came from, so I cannot
  tell whether the chunked total is within noise of the synchronous one (63 ms of 1,832 ms is ~3%) or
  whether the two worst stalls were re-measured after the budget changed.
- **`CodeLines`' caching contract**, which decides whether risk 4 is real.
- The commit message, the PR text, the branch, the author, diagnostics, and whether any test exists for this
  file at all — I was told these are not available, and each of risks 3, 4 and 5 would have been resolved or
  dismissed by one of them.
