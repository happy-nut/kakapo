# pr171 — reader B

## 1. What this change does

It adds a garbage collector for language-server caches, and wires exactly one end of it up.

The new file `src/server-cache.ts` declares, in one place, where each language family's server cache
lives and how long-lived it is: `SERVER_CACHE_DIRECTORIES` maps six families (go, rust, java, kotlin,
ruby, php) to a folder name under the OS temp directory, and `SERVER_CACHE_SCOPES` says whether that
family gets one cache shared by every checkout (`go`) or one cache per worktree (the other five).
`serverCacheKey` turns that policy into a path component — the literal `"shared"` for a shared family,
otherwise the first 16 hex digits of a sha256 of the resolved root — and `serverCacheDirectory` joins
`<tmpdir>/<folder>/<key>`, throwing if a family has no row in the table. `markServerCacheUsed` creates a
cache directory and stamps its mtime to now, i.e. it is the "this cache is in use" writer.

The reclaim half reads that stamp back. `reclaimableServerCaches` walks the declared folders, skips
shared-scope families outright, and collects any child directory whose mtime is older than 30 days,
stopping at 24 candidates per run; `reclaimServerCaches` `rm -rf`s each one and returns what it managed
to delete. Both take `base`, `now`, `unusedForDays` and `limit` overrides, which is how a test can drive
them without a real clock or a real temp directory.

In `src/app-main.ts` the only thing imported from that module is `reclaimServerCaches`. Twenty seconds
after the first window is created (`SERVER_CACHE_RECLAIM_DELAY_MS`, a new constant at line 828), the app
fires it once, unref'd so it cannot hold the process open, and logs a count to stderr if it deleted
anything. Nothing else in the change calls into the new module.

Two unrelated edits ride along in the same diff. `symbolCacheFile` (line 913) stops deriving a shared
path itself — the old body called `commonGitDir(root)`, stripped the trailing `.git`, and handed the
result to `workspaceSymbolCacheFile` — and now calls `repositorySymbolCacheFile(app.getPath("userData"),
root)`; the `commonGitDir` and `workspaceSymbolCacheFile` imports are dropped. And an analysis status
message (lines 904–905) gains two counters, `indexedFiles` and `reusedFiles`, both defaulted to 0.

For the person merging it: the sweeper is live, the cache-path and cache-use half of the module has no
caller in this change, and the symbol-cache path moved. Those three facts are the review.

## 2. What might break

1. **A cache that is in use gets deleted, because a directory's mtime is not a record of use.**
   `reclaimableServerCaches` judges staleness only by `statSync(candidate).mtimeMs` (server-cache.ts:68).
   The writer that would make that stamp mean "in use" is `markServerCacheUsed` (:43–49), and nothing
   calls it: the file is new, so every importer of it has to be inside this change, and the single import
   in app-main.ts:14 is `reclaimServerCaches` alone. Left to the filesystem, a directory's own mtime moves
   only when its direct entries change — a server reading its index, or rewriting files in a subdirectory,
   does not touch it. So a cache that has been in continuous use for months can read as "unused for 30
   days" and be `rm -rf`'d 20 seconds after any window opens. What you would see: a second kakapo window
   opens and a language's go-to-definition or usages go empty in the window that was already running, or
   its server dies and re-indexes from nothing; intermittent, and never reproducible on a fresh machine.
   The mirror-image outcome is just as consistent with this material: if the servers do not in fact write
   to `<tmpdir>/kakapo-<family>/<key>` yet, `readdirSync` throws, every family is skipped by the `catch
   { continue; }` on :62, and the sweeper is a silent no-op that logs nothing — indistinguishable, from
   outside, from "nothing was stale".

2. **The 30-day window may be unreachable, so the feature never fires on a real machine.** The default
   base is `tmpdir()` (:54) and the default window is `RECLAIM_UNUSED_DAYS = 30` (:29). Temp directories
   are exactly the place the OS itself reclaims — cleared at boot, and aged out by the system's own
   policy — so asking for a child of `tmpdir()` that has not been written to for a month is asking for a
   state that may not survive long enough to exist. The two overrides that exist, `base` and `now`
   (:52, :56), are precisely what a test needs to avoid both of those realities, so a green test here
   proves nothing about the shipped default. What you would see: disk under the temp directory keeps
   growing, the stderr line from app-main.ts:643 never appears, and there is no way to tell that from
   "working correctly, nothing was old enough".

3. **A failed delete leaks the cache permanently and silently.** `reclaimServerCaches` wraps
   `await rm(directory, { recursive: true, force: true })` in a bare `try { } catch { }` (:80–83).
   `force` suppresses a missing path, not a permission error, and toolchain caches are routinely written
   read-only, so the recursive delete can remove part of the tree and then throw. The entries it did
   remove bump the parent directory's mtime to now, which puts it back inside the cutoff on :68 — so it
   will never be a candidate again, and the `catch` means it is never named in the returned list or the
   log. What you would see: a half-emptied cache directory that survives every future sweep, a server
   that either re-indexes from scratch on every launch or trips over the remains of its own index, and a
   log line reporting a count that does not match the space actually freed.

4. **The per-run budget is spent in declaration order, and the largest cache is exempt.** In
   `reclaimableServerCaches`, `limit` is checked inside the key loop with an early `return stale` (:64)
   while the outer loop walks `Object.entries(SERVER_CACHE_DIRECTORIES)` in the order the table declares
   them (:9–16: go, rust, java, kotlin, ruby, php). Twenty-four stale rust or jdtls keys return before
   `kakapo-sorbet` or `kakapo-phpactor` is ever read, and since the sweep is a one-shot `setTimeout` per
   launch (app-main.ts:641) rather than an interval, the last families can starve indefinitely. Mean-
   while the `go: "shared"` row (:19) is skipped by the `continue` on :60, so the one cache every
   checkout shares — the one most likely to be the biggest — is never reclaimed by anything.

5. **The symbol cache moved, so existing caches are orphaned and worktrees may stop sharing one.**
   `symbolCacheFile` (app-main.ts:913) used to collapse every worktree of a repository onto its common
   git directory before building the path; it now passes `root` straight to `repositorySymbolCacheFile`.
   If that function does not redo the collapsing internally, each worktree gets its own symbol cache and
   a cold index on first open; either way the path it returns is unlikely to be byte-identical to the old
   one, so every cache already written under `userData` becomes unreadable and unreferenced, with nothing
   in this change to prune it. What you would see: the first launch after upgrading re-indexes a project
   that was already indexed, sibling worktrees each pay that cost, and old cache files accumulate under
   the app's user-data directory.

## 3. What I could not determine

- **Whether `markServerCacheUsed`, `serverCacheDirectory`, `serverCacheKey` or `SERVER_CACHE_SCOPES` have
  any caller.** My whole first risk turns on this. The file is new, so an importer must be a file this
  change touched, and `files.md` lists two files — but I have no find-usages, no symbol index, and no way
  to know whether `files.md` is the entire changeset (there is no commit message, no pull-request body,
  and no test file listed, which is itself suspicious for a module this testable).
- **Whether the language servers already write to `<tmpdir>/kakapo-<family>/<key>` today.** That decides
  whether risk 1 or its mirror image is the real one, and the table reads equally well as a description
  of existing layout or as a layout nothing produces yet. The files that spawn the servers are not here.
- **What `repositorySymbolCacheFile` does with `root`** — specifically whether it resolves to the common
  git directory the way the deleted `commonGitDir(root).replace(/[\\/]\.git$/, "")` did, and whether the
  path it returns matches what `workspaceSymbolCacheFile` used to return. `src/workspace-data.ts` is not
  in this material. I also cannot tell whether `workspaceSymbolCacheFile` still has other callers or is
  now dead.
- **Whether `root` is canonical before it reaches `serverCacheKey`.** `resolve()` normalizes lexically
  only: a symlinked worktree, a `/tmp` versus `/private/tmp` spelling, or a case difference yields a
  second 16-hex key for the same tree, doubling the cache. I cannot see where the roots come from.
- **Whether any family outside those six rows reaches `serverCacheDirectory`.** It throws (:39) where
  every other function in the file swallows, so a seventh language would fail loudly rather than run
  uncached — but with no caller list I cannot say whether that path exists.
- **Whether `SERVER_CACHE_RECLAIM_DELAY_MS` is initialized by the time line 645 reads it.** It is a
  `const` declared at line 828 and used at line 645; that is fine if 641–645 run in a promise callback,
  which the `}).catch(...)` on 646 and the dangling `else app.quit()` on 650 imply — but the statement
  that opens that block is inside the 610-line fold, so I am inferring the shape rather than reading it.
- **Who consumes the status message at lines 904–905, and whether `indexedFiles`/`reusedFiles` are ever
  actually set.** Both are read as `status.x ?? 0`, so a producer that never sets them shows a confident
  zero. I cannot see the renderer, the preload typing, or any test asserting that payload's shape.
- **Whether two instances launching together both sweep the same directories**, and whether anything
  takes a lock. No lock is visible, and `force: true` would hide the collision.
- **The base revision's behaviour**: whether these caches were reclaimed by anything at all before this
  change, which is what would tell me if risk 2's "never fires" is a regression or just an unfinished
  feature. No base label, no history, no diagnostics, no test run.
