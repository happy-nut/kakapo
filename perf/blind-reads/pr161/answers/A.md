# Reader A — pr161

**1. What this change does.**

It adds `src/review-bodies.ts`, a new main-process-side module, and deletes one exported function from
`src/diff.ts`. The new file's header states the purpose plainly: the main process needed only two things out
of the review machinery — a count of the files a build carried, and a cheap hash of the review's inputs to
decide whether to rebuild — but getting them meant importing `review-workspace.ts`, which drags in
`buildDiffReview` and with it diff2html and highlight.js, about 100ms of parse on every cold start of a
process that will never build a review. So the two cheap things, plus the `ReviewWorkspaceOptions` type they
both need, are pulled into a module main can import on its own; the build worker imports both.

The machinery is three pieces. First, an on-disk store for per-file diff text: `writeReviewBodies` concatenates
every file's unified diff into one `bodies.diff` next to the build's target and returns a flat `offsets` array
of `[start, length]` pairs, and `readReviewBody` fetches one body back with `openSync` + `readSync` at that
offset, so a body costs a slice read with nothing parsed, indexed or retained between requests.
`allReviewBodies` is the one bulk reader (for the caller that searches the whole review for a path) and
`reviewBodyCount` is `offsets.length / 2`. Second, `reviewDiffSignature`, the watch-tick probe: it hashes the
base ref, a `rev-parse` of the upstream, the staged/worktree mode, `git diff --raw` output, a `(size, mtime)`
stat for every path that `--raw` named, and the same for untracked files. The long comment says what this
replaced and why: hashing the real unified diff cost 15s of blocked main thread per sweep on a 1,352-file
compare plus 1.6s decoding 106 MB and 4s hashing, which was the app-wide lag on a workspace switch; `--raw` is
kilobytes and moves if and only if content moves. The stats are there because `--raw` prints an all-zero blob
for an unstaged edit, so the raw line alone would sleep through exactly the edits the watch exists for. Third,
the `-5` in `diff.ts` removes `sourceContentCacheStats()`, the exported diagnostics accessor on the source
content cache.

For the merge decision, note what this screen shows and does not: no file in this change imports the new
module, and no file is shown losing these functions. So the rewiring the header describes — main importing
this instead of `review-workspace.ts`, and the old copies going away — is either in another commit or outside
what I was given. As presented this is new code plus one deletion.

**2. What might break.**

1. **A rebuild invalidates offsets a reader still holds — `reviewBodiesFile` / `readReviewBody` in
   `src/review-bodies.ts`.** The bodies path is a pure function of `target` (`join(dirname(target),
   "bodies.diff")`), `writeReviewBodies` overwrites it in place with a single non-atomic `writeFileSync`, and
   the returned `{file, offsets}` carries nothing that identifies which build wrote the bytes. `readReviewBody`
   then reads `length` bytes at `start` and ignores the return value of `readSync`, into a
   `Buffer.allocUnsafe(length)`. If a newer, longer build has landed, the read succeeds and returns another
   file's diff text with no error; if the newer build is shorter, or the read lands mid-write, the tail of the
   buffer is uninitialised heap and gets `toString("utf8")`'d straight into the review. The author clearly
   expected replacement — the `catch` returns `""` with the comment "the build that wrote it has been
   replaced" — but only the throwing variant of replacement is handled. What you would see: after the watcher
   fires a rebuild with a window open, clicking a file shows a different file's diff, or a diff that ends
   mid-line, or a block of mojibake; `allReviewBodies` fails more quietly still, because `subarray` clamps, so
   the whole-review path search just stops finding things.

2. **A filename git quotes is permanently "gone" — the `touched` map in `reviewDiffSignature`.** `--raw` is
   asked for without `-z`, and git's default `core.quotePath` prints a non-ASCII or control-character path as
   an escaped, double-quoted string (`"src/\355\225\234.ts"`). `statSync(join(root, path))` on that literal
   throws, the entry becomes `` `${path}\0gone` ``, and "gone" never changes. That kills the stat guard for
   precisely the case it was written for: an unstaged edit, whose `--raw` line shows an all-zero new blob and
   therefore does not move either. Both inputs to the hash are then frozen for that file. What you would see:
   edits to files with non-ASCII names (and only those) never refresh the review — the diff sits at whatever
   the last build produced, with no error anywhere, while editing an ASCII-named file in the same repo works.

3. **The deleted export in `src/diff.ts`, `sourceContentCacheStats()`.** It was an exported function whose own
   comment says it existed so the 64 MB budget above it is "observable rather than a claim in a comment", and
   nothing in this change replaces it or is shown dropping a call to it. If a test, a bench, or a debug IPC
   handler still imports it, the first thing anyone sees is a compile error at the importer ("has no exported
   member `sourceContentCacheStats`") or that test failing to load — and if it is reached dynamically instead,
   a diagnostics panel that used to print entries/bytes/limit now prints nothing. This is also the one part of
   the change unrelated to the stated purpose, which is where an unnoticed caller usually survives.

4. **An A→B compare rebuilds on edits that cannot affect it — the `touched` block in `reviewDiffSignature`.**
   When `options.target` is set the review is two committed revisions, but `touched` still stats the *working
   tree* for every path the `base..target` diff named. Touching any of those files locally changes the hash
   even though the reviewed content is immutable. What you would see: while reading an already-merged patch
   set, the window rebuilds and resets (scroll position, open folds) whenever you edit an unrelated file that
   happens to appear in that commit range.

5. **`upstreamRevision` is computed off the un-canonicalised root and unguarded — line 89 of
   `reviewDiffSignature`.** Every other git call in the function uses `canonicalWorkspaceRoot(options.root ??
   process.cwd())`; this one uses `options.root` raw, so if canonicalisation would have moved the root (a
   worktree, a symlinked path) this one call asks a different directory than the rest of the signature. It also
   has no guard around `rev-parse` of a ref that may have been deleted upstream, on a call path the comment
   says runs on every watch tick and every activation in the main process. What you would see: the watch
   silently stops advancing after a remote branch is deleted, or — if `git()` throws — an unhandled rejection
   on a timer rather than at a user action, which is the hardest kind to attribute. Note also that the hash
   mixes `base ?? "HEAD"` as the literal ref *string*, not a resolved revision.

**3. What you could not determine.**

- Whether anything still calls `sourceContentCacheStats`. There is no usage search, no symbol index and no
  compiler here, and `diff.ts` is 708 lines of which I was shown 12.
- Whether this is a move or a duplicate. No file in this change loses `ReviewWorkspaceOptions`,
  `reviewDiffSignature` or the bodies helpers, and nothing imports the new module, so I cannot tell whether
  `review-workspace.ts` still has its own copies (two implementations of the signature, main and worker able
  to disagree forever) or whether the new file is inert until a later commit. That also means the 100ms
  cold-start claim is unverified: nothing I can see actually stops main importing the heavy module.
- What `git(root, args)` does: whether it passes `-C root` or sets cwd (which decides whether `--relative`
  paths line up with `join(root, path)`), whether it disables `core.quotePath` (which decides whether risk 2
  is real), and whether it throws or returns `""` on a failing command (which decides what a bad
  `rev-parse` does to a watch tick).
- What `canonicalWorkspaceRoot` returns for a git worktree or a symlinked path. If it differs from the root
  the review was built against, every `statSync` misses and the stat half of the signature is dead for every
  file, not just quoted ones.
- Who holds `{file, offsets}`, for how long, and whether it is swapped atomically with each build — the whole
  of risk 1 turns on that. Related: what `target` is, and whether `dirname(target)` is guaranteed to exist
  before `writeFileSync`, since nothing here creates it.
- What the previous signature hashed and how the consumer compares it, so I cannot tell whether switching to
  `--raw` changes behaviour for existing reviews or is a brand-new code path, nor what happens when two
  consecutive signatures differ for a reason that is not a content change.
- Whether `writeReviewBodies` is ever called with an empty `diffs` array, and whether `offsets` can reach a
  reader with odd length — `reviewBodyCount` would then return a fractional count and `allReviewBodies` would
  read a `NaN` length.
- Every number in this change (100ms, 15s, 1.6s/106 MB, 4s, the 64 MB budget) comes from a prose comment. No
  bench output, no profile and no test result is in this material.
