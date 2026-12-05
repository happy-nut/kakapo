# Reader A — pr161-budget

## 1. What this change does

This is a main-process latency change, not a feature. Nothing a reviewer clicks is supposed to look
different afterwards.

It adds one new leaf module, `src/review-bodies.ts` (143 added lines, the whole file), and deletes five
lines from `src/diff.ts`. The new file is explicitly a split out of the review-workspace module: its header
says it holds "everything about a built review that the MAIN process needs, and nothing that builds one",
because reaching the builder dragged `diff2html` and `highlight.js` into the main process — ~100 ms of
parse on every cold start — merely so main could call `reviewBodyCount` and hash a watch signature. Main is
meant to import this file; the build worker imports both.

Three pieces of machinery live in it.

First, the review's per-file diff bodies move out of memory and into a side-car file. `reviewBodiesFile`
puts `bodies.diff` next to a build target; `writeReviewBodies` appends each file's unified diff in build
order and returns a flat `offsets` array of `[start, length]` pairs; `readReviewBody` reads one body by
`openSync`/`readSync` at that offset; `allReviewBodies` slurps the file once for the single caller that
needs every body (folding context open); `reviewBodyCount` is `offsets.length / 2`. The design claim is
that a body costs a slice read with nothing retained between requests.

Second, `reviewDiffSignature` replaces hashing the unified diff on the watch tick. The comment reports the
old cost on a 1,352-file compare: 15 s of blocked main thread per sweep plus 1.6 s decoding 106 MB and 4 s
hashing. The new probe asks `git diff --no-ext-diff --find-renames --relative --raw --abbrev=40` (with
`--cached`, `base`, or `base target` depending on mode), then — because `--raw` prints an all-zero blob for
an unstaged edit and so would sleep through exactly the edits the watch exists for — stats every path the
raw output names and folds `path\0size\0mtime` into the hash, plus the same for untracked files when they
are included. The hash covers base, the resolved upstream revision, staged-vs-worktree, the raw output, the
stat lines and the untracked lines. The comment is careful to say this is a cheap change-detector only; the
real signature is still the one the build computes from the diff itself.

Third, `ReviewWorkspaceOptions` is declared here (root, base, baseLabel, target, staged, includeUntracked,
context, ignoreWhitespace). Worth flagging for whoever merges it: the window's own reading order says
"ReviewWorkspaceOptions: nothing in this project calls it". Either the callers were not moved onto this
copy and the original declaration still exists elsewhere, or the index does not see type references. If it
is the first, the startup win this change exists for does not happen and the two declarations will drift.

The `src/diff.ts` side is a pure deletion: the exported `sourceContentCacheStats()`, which reported
`entries/bytes/limit` for the 64 MB `sourceContentCache`, is gone. Its own comment said it existed "so the
budget is observable rather than a claim in a comment"; after this change the budget is a claim in a
comment again. (Pre-existing and untouched, visible in the context lines: that cache carries two
near-identical `ponytail:` comments, lines 23-25 and 27-28.)

## 2. What might break

1. **`readReviewBody` in `src/review-bodies.ts` reads a fixed path by raw offset and ignores the short
   read.** `reviewBodiesFile` is `dirname(target) + "/bodies.diff"`, and `writeReviewBodies` overwrites it
   with `writeFileSync`. The author anticipated the file being replaced — the `catch` comment says "the
   build that wrote it has been replaced" — but replacement is not an exception: `openSync` succeeds and
   `readSync` happily returns fewer bytes than asked for, and its return value is never checked. The buffer
   is `Buffer.allocUnsafe(length)`, i.e. uninitialised, and the whole buffer is then `toString("utf8")`.
   What someone sees: after a rebuild while a review is open (edit a file, then click a file whose body the
   renderer had not fetched yet), the diff pane shows the wrong file's diff, a body cut off mid-hunk, or
   binary garbage from uninitialised heap. `allReviewBodies` has the same exposure more quietly —
   `subarray` clamps, so folding-context open just stops finding paths instead of failing.

2. **`reviewDiffSignature`'s stat layer silently gives up on any path git quotes, and that is the only
   layer that sees unstaged edits.** `git diff --raw` prints paths C-quoted when they contain non-ASCII or
   special bytes (`core.quotePath` is on by default), so `statSync(join(root, path))` throws for them and
   the entry degrades to the constant `path\0gone`. Since the raw line itself does not move for an unstaged
   edit (all-zero new blob), the signature does not move at all. What someone sees: edits to files with
   Korean or other non-ASCII names, or inside such a directory, never refresh the window — the app looks
   like it is ignoring their saves, while editing an ASCII-named file in the same repo refreshes fine. The
   `untracked` branch has the identical fallback and the identical blind spot.

3. **`reviewDiffSignature` hashes one base and diffs another.** `base = reviewBase ?? options.base` goes
   into the digest, but the `git diff` arguments use `options.base ?? "HEAD"` — `reviewBase` never reaches
   them, and the `options.target` branch ignores `reviewBase` outright. The parameter only exists because
   the two can differ (the comment on `baseLabel` says the compare dropdown resolves a branch to its
   merge-base before diffing). What someone sees: in a compare mode where the resolved base differs from
   the stored one, the probe watches the wrong revision pair — the window keeps showing a stale diff after
   the base moves (new commits upstream), or, in the mirror case, rebuilds on every tick and the app is
   busy forever.

4. **The deleted `sourceContentCacheStats` in `src/diff.ts` was an export.** If a test, an IPC handler or a
   dev readout still names it, the first thing anyone sees is a build/type error naming
   `sourceContentCacheStats`; if the caller went in the same change and I was not shown it, the cost is
   instead that the 64 MB cache has no readout, so the next leak in it is unmeasurable — which is the
   failure its own comment was written against. I cannot tell which from this screen.

5. **`writeReviewBodies` peaks at several copies of the whole review.** It builds one `Buffer` per diff,
   keeps them all in `chunks`, and then `Buffer.concat`s them — so at write time the strings, the per-file
   buffers and the concatenated buffer are live together. On the 1,352-file / 106 MB review the comments
   use as the motivating case, that is a few hundred MB of transient peak in the process that writes.
   What someone sees: the big-review case this change was made for spikes memory hard or kills the build
   worker, while the steady-state read path it fixed behaves exactly as advertised.

## 3. What I could not determine

- **Whether the change achieves its stated purpose at all.** The entire justification is that main stops
  importing the builder (and so `diff2html`/`highlight.js`). I was not shown `review-workspace.ts`,
  `app-main`, or any import list, and the reading order says nothing in the project references
  `ReviewWorkspaceOptions`. So I cannot tell whether callers were migrated, whether a second declaration of
  that type still exists, or whether the 100 ms is actually saved. I also cannot tell whether
  `./git.js`, which this new file imports, is itself cheap.
- **What `target` is in `reviewBodiesFile(target)`.** The word means a revision in `ReviewWorkspaceOptions`
  and `reviewDiffSignature`, and a file path here, in one file. Risk 1 is much worse if the path is shared
  across builds and mostly harmless if each build gets its own directory, and I cannot see which. For the
  same reason I cannot tell whether `bodies.diff` ever lands inside the repository being reviewed
  (`dirname` of a bare name is `"."`, i.e. the process cwd).
- **Whether the offsets and the file are ever checked against each other.** No generation counter, size or
  signature is passed alongside `{ file, offsets }` in anything I was shown, and I could not see the
  renderer or IPC boundary that carries them.
- **What `canonicalWorkspaceRoot` returns relative to the folder the user opened.** `diff.ts`'s surviving
  comment says the builder runs git from the opened folder and uses `--relative` to rebase paths to it;
  this probe runs git from the canonical root instead. If those differ (subdirectory open, worktree,
  symlinked path), both the scope of the raw diff and the `join(root, path)` in the stat layer are wrong,
  and I could not resolve it from the screen.
- **Where `reviewBase` and `reviewUpstream` come from, and whether they can diverge from `options.base`.**
  That is exactly what decides whether risk 3 is real or theoretical.
- **Whether `options.context` and `options.ignoreWhitespace` need to be in the signature.** They are not.
  If toggling "ignore whitespace" or changing context relies on the watch tick, nothing refreshes until
  something else changes; if those toggles rebuild directly, it is correct to leave them out. I could not
  see the toggle path.
- **Whether `sourceContentCacheStats` had callers**, and whether any test covers `readReviewBody`'s
  short-read or stale-file path. The window told me no test names changed in either file, which is not the
  same as there being no tests.
- **Every number in this change is the author's.** The 100 ms cold start, the 15 s sweep, the 1.6 s decode,
  the 4 s hash: I had no profile, no run and no measurement, so I ranked nothing on them and treated the
  performance claims as unverified. (mode principle *Explain the Number*: a number read out of a comment is
  not a measurement, so it does not get to order my risks. *Prove It Works*: the only artifact I could
  verify against was this screen, so every item above is pinned to a line I was actually shown.)
- **The material's own counts disagree.** The file list says `diff.ts −5` and `review-bodies.ts +143`,
  which is 148 changed lines, while the README says 144 and shows "the first 150". I cannot tell whether
  something was elided, so I do not know if any of the 143 added lines above is in fact the last one.
