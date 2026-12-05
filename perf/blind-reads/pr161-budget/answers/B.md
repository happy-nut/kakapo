# pr161-budget — reader B

**1. What this change does.**

It adds one new module, `src/review-bodies.ts` (143 lines, the whole file), and deletes five lines from
`src/diff.ts`.

The new module's own header states its purpose: split "everything about a built review that the MAIN
process needs" away from the code that *builds* one. The claim is that `review-workspace.ts` reaches
`buildDiffReview`, and through it diff2html and highlight.js, so app-main was paying ~100ms of parse on
every cold start merely to call `reviewBodyCount` and hash a watch signature. This file is meant to be the
cheap half: main imports it, the build worker imports both.

It carries three things. First, the `ReviewWorkspaceOptions` type (root, base, baseLabel, target, staged,
includeUntracked, context, ignoreWhitespace). Second, a bodies store: `writeReviewBodies` concatenates the
per-file unified diffs into one `bodies.diff` beside the build target and returns a flat offsets array of
`[start, length]` byte pairs; `readReviewBody` pulls one diff back with `openSync`/`readSync` at that
offset; `allReviewBodies` reads the whole file for the single caller that needs every diff (fold-context
open); `reviewBodyCount` is `offsets.length / 2`. The point is that a body costs a file slice rather than
retained heap. Third, `reviewDiffSignature`, a cheap "has anything changed since the last build" probe for
the watch tick: instead of hashing the unified diff (the comment says 15s of blocked main thread, 1.6s to
decode 106 MB and 4s to hash it on a 1,352-file compare) it runs `git diff --raw --abbrev=40` and hashes
that, plus a `(path, size, mtime)` stat for every path the raw output names, plus the same triple for
untracked files. The stat pass is there because `--raw` prints all-zeros for an unstaged side, so the raw
line alone does not move when a working-tree edit does.

The `src/diff.ts` side is a pure deletion: the exported `sourceContentCacheStats()`, which returned
`sourceContentCache.stats()` for the 64 MB `ByteBudgetCache`. Its own comment said it existed "so the
budget is observable rather than a claim in a comment".

The thing I would say to whoever merges it: as presented, this change is an addition nobody references.
The changed-file list is exactly two entries, and neither of them is `review-workspace.ts` or app-main, so
nothing in this diff imports the new module — and the window's reading order reports that nothing in the
project calls `ReviewWorkspaceOptions`. So the startup win the header argues for is not delivered by this
diff, and if these functions and that type still exist in `review-workspace.ts`, there are now two copies
to drift apart. The only live behaviour change in front of me is the removed export.

**2. What might break.** (ranked, most likely first)

1. **`src/diff.ts` — the deleted `sourceContentCacheStats` export.** Five lines removed with nothing put
   back, and no test name changed in either file. Any remaining caller breaks: a diagnostics IPC handler, a
   memory bench, or a test that asserts the 64 MB cap. What you would see: the build failing with "has no
   exported member 'sourceContentCacheStats'", or a diagnostics/stats row rendering empty. Second-order:
   the 64 MB budget goes back to being an unmeasured claim in a comment, so the next heap regression in
   that cache has nothing watching it.

2. **`review-bodies.ts`, `readReviewBody` (lines 50–60) — the `readSync` byte count is ignored and the
   buffer is `allocUnsafe`.** `bodies.diff` is one fixed filename per directory and `writeReviewBodies`
   replaces it whole with a non-atomic `writeFileSync`. A read that races a rebuild, or one that uses
   offsets from the previous build, still *opens* fine — the path exists — so the `catch` that is supposed
   to cover "the build that wrote it has been replaced" never fires. If the new file is shorter than
   `start + length`, `readSync` returns fewer bytes and the tail of the returned string is uninitialized
   heap. What you would see: a file's diff with a truncated or garbled tail, random characters or
   fragments of unrelated memory, nondeterministically and worse on large reviews — or, with offsets that
   outlived their build, confidently the wrong file's diff.

3. **`review-bodies.ts`, `reviewDiffSignature` — `options.context` and `options.ignoreWhitespace` are not
   in the hash** (the `createHash("sha1")` chain, lines 129–141: base, upstream, staged/worktree, raw,
   touched, untracked). Both change the diff the builder produces and neither can change `git diff --raw`
   output, so the probe answers "nothing changed". If the watch tick is the gate on rebuilding, changing
   the context-line count or toggling ignore-whitespace silently does nothing. What you would see: the
   whitespace toggle flipping with the diff unchanged on screen, then the setting taking effect minutes
   later on an unrelated save or on reopening the window.

4. **`review-bodies.ts`, `allReviewBodies` (lines 64–75) — `readFileSync` of the whole bodies file, then
   one JS string per slice.** On the review this file's own comments size at 1,352 files and 106 MB, the
   one caller named (fold-context open, which searches the review for a path) materializes all of it plus
   a string per file, which is the heap the change exists to avoid. What you would see: a multi-second
   freeze, or an out-of-memory, at the moment folding context is opened on a very large compare.

5. **`review-bodies.ts`, `reviewDiffSignature` — two different roots in one function.** The upstream
   `rev-parse` runs against raw `options.root` (line 89) while every later git call and every `statSync`
   uses `canonicalWorkspaceRoot(...)` (line 98 onward). On a symlinked or non-canonically spelled worktree
   the two can disagree about which repository answers. What you would see: the watcher throwing on that
   worktree, or never noticing an upstream move there, so the review never refreshes. The `options.root ??
   process.cwd()` fallback is also unreachable, since `root: string` is declared required.

**3. What you could not determine.**

- **Whether anything imports the new module.** This is the question that decides whether the change is a
  win, a no-op, or a duplication. I could not open `src/review-workspace.ts` or app-main, so I cannot tell
  whether these functions and `ReviewWorkspaceOptions` were *moved* (old copies deleted — which would mean
  a third changed file that the list does not show) or *copied*. The window's "nothing in this project
  calls it" badge is on a type, and a symbol index may not count type references, so I would not hang the
  conclusion on it alone.
- **Whether `sourceContentCacheStats` had a caller.** I wanted find-usages on that one symbol and the
  window only offers me a caller count for the symbol its reading order names. Without it I cannot say
  whether risk 1 is a build break or dead-code removal.
- **Whether a `bodies` record outlives the build that wrote it** — persisted to disk, sent across a
  process boundary, held by a renderer across a rebuild — and whether it carries any build identity. That
  is the difference between risk 2 being a narrow race and being routine.
- **What `target` points at, and whether two windows or two workspaces can end up sharing one
  `bodies.diff` directory.** `reviewBodiesFile` derives the name from `dirname(target)` and I never see a
  caller passing `target`.
- **What triggers a rebuild after a settings change.** If changing context or ignore-whitespace calls the
  builder directly rather than waiting for a watch tick, risk 3 does not exist. I have no caller of
  `reviewDiffSignature` and no watcher code.
- **Whether `offsets` parity is ever validated.** An odd-length array makes `reviewBodyCount` return a
  half and makes `allReviewBodies` compute `start + undefined`. Whether that array can arrive from JSON or
  from an older format, I cannot see.
- **Every number in the justification is the author's claim.** 100ms of cold-start parse, 15s of blocked
  main thread, 1.6s decoding 106 MB, 4s hashing. No profile, no test result, no run of anything was
  available, and the 100ms is the entire argument for the split.
- **Whether the `--raw` + stat pair can miss a content change.** The comment reasons it out for the
  unstaged-blob case, but I could not check submodules, mode-only changes, or a path `--relative` plus
  `-- .` excludes when the opened folder is a subdirectory of the repository.
- **The line arithmetic does not close.** The badges say `diff.ts −5` and `review-bodies.ts +143`, which is
  148, while the README says 144 changed lines and shows me the first 150. The two entries in the
  changed-file list say there is no third file, but I cannot reconcile the counts, so I am not certain the
  budget covered the whole change.
- **One observation I could not act on:** in the `src/diff.ts` context, lines 23–25 and lines 27–28 are
  near-identical "ponytail" comments saying the same thing about one global byte budget, one attached to
  the type and one to the cache, and the deleted function sat directly between them. That region looks
  like it has already been edited twice over, but those lines are unchanged context, so this change neither
  caused nor cleans it.
