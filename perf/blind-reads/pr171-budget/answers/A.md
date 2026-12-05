# Reader A — pr171-budget

## 1. What this change does

It adds a disk budget for the caches that bundled language servers keep in the OS temp directory, and it
wires a once-per-launch sweeper that deletes the ones nobody has used for a month.

The machinery is one new module, `src/server-cache.ts` (86 lines, all new), plus four lines of wiring in
`src/app-main.ts`. The module is two parallel tables keyed by language family: `SERVER_CACHE_DIRECTORIES`
maps `go|rust|java|kotlin|ruby|php` to a directory name under `tmpdir()` (`kakapo-go`, `kakapo-rust`,
`kakapo-jdtls`, …), and `SERVER_CACHE_SCOPES` maps the same six families to `"shared"` or `"worktree"`.
Scope decides the key: `serverCacheKey` returns the literal `"shared"` for a shared family (Go — one cache
for every project on the machine) and the first 16 hex characters of `sha256(resolve(root))` for a
worktree-scoped one, so each checkout gets its own. `serverCacheDirectory(family, root, base = tmpdir())`
joins the two and throws if a family has no declared directory. `markServerCacheUsed(dir)` creates the
directory and touches its mtime — that mtime is the whole liveness signal.

Reclaiming is a pure lister plus a deleter: `reclaimableServerCaches` walks every worktree-scoped family's
directory, skipping shared ones outright, and collects children whose `mtime` is older than
`RECLAIM_UNUSED_DAYS = 30`, stopping at `RECLAIM_PER_RUN = 24` candidates; `reclaimServerCaches` `rm -rf`s
each and returns the ones it actually removed. Both take `{ base, unusedForDays, now, limit }` so a test can
drive them against a scratch tree with a fake clock.

`src/app-main.ts` calls it exactly once, in the app-ready `.then` right after the first window is created:
a `setTimeout` at `SERVER_CACHE_RECLAIM_DELAY_MS = 20_000` (new constant, parked next to the LSP budget
constants) runs `reclaimServerCaches()` with no options — so `tmpdir()`, 30 days, 24 per run — logs a
one-line count to stderr if anything went, and swallows rejection with `() => { }`. The timer is
`.unref?.()`'d, so it never holds the process open and never fires at all if the user quits within 20
seconds.

Two unrelated edits ride along in the same diff. `symbolCacheFile` stops deriving its path from
`commonGitDir(root)` (that line is deleted, and `commonGitDir` drops out of the `./git.js` import) and now
returns `repositorySymbolCacheFile(app.getPath("userData"), root)` — the symbol cache moves out of the
repository being reviewed and into app user data. And the `onStatus` perf mark gains `indexedFiles` and
`reusedFiles` from the analysis status. Nothing in the 101 changed lines is a test.

## 2. What might break

1. **The sweeper and whatever writes those caches can disagree, and nothing would say so.** In
   `src/server-cache.ts`, the `SERVER_CACHE_DIRECTORIES` / `SERVER_CACHE_SCOPES` tables and
   `serverCacheKey`'s hash are the sweeper's model of the on-disk layout, but no line in this change calls
   `serverCacheDirectory`, `markServerCacheUsed` or `serverCacheKey`. If the code that actually spawns the
   servers uses a different base (not `tmpdir()`), different directory names, or a different key, the sweep
   walks an empty or wrong tree. It would be invisible: `readdirSync` failure is `catch { continue; }`,
   `statSync` failure is `catch { }`, `rm` failure is `catch { }`, and app-main's rejection handler is
   `() => { }` — four swallowed paths. What someone would see: the
   `[kakapo] reclaimed N language-server caches` line never appears, no reclaim ever happens, temp keeps
   growing exactly as before, and the change looks like it works because a dead sweeper and an idle one
   print the same thing (nothing).
2. **A cache in active use gets deleted under a running server.** `reclaimableServerCaches` tests nothing
   but `info.mtimeMs < cutoff`; it has no notion of a currently open window, a lock file, or a live process,
   and the only thing that refreshes the mtime is `markServerCacheUsed`, which (by its name and its
   `mkdirSync`) looks like a start-up touch. A directory's mtime does not move when files *inside* it are
   rewritten, so a project read every day whose cache has reached steady state can cross the 30-day line,
   and a long-lived session or a second instance launching will then `rm -rf` it. What someone would see:
   mid-session, go-to-declaration / find-usages for that language starts answering nothing or answering
   stale positions, or the server dies; next launch silently reindexes a project that was already indexed.
3. **`symbolCacheFile` changed where the symbol cache lives, and that is a behaviour change with no visible
   test.** In `src/app-main.ts`, the old body keyed off `commonGitDir(root)` — one cache for a repository and
   all its worktrees — and the new body is `repositorySymbolCacheFile(app.getPath("userData"), root)`. If
   that helper keys by root, sibling worktrees stop sharing and each re-scans from scratch; if it keys by
   something coarser (basename, repo name), two different checkouts can land on one file. What someone would
   see, respectively: a first open of a sibling worktree that used to be instant now takes a full index; or
   navigation in project B answering with symbols from project A, which reads as the app being confidently
   wrong rather than slow. Either way, every existing cache at the old path is orphaned and nothing in this
   diff removes it.
4. **The one cache every project shares is the one the sweeper refuses to touch.** `SERVER_CACHE_SCOPES.go`
   is `"shared"`, so Go's cache is a single `<tmp>/kakapo-go/shared`, and `reclaimableServerCaches` begins
   its family loop with `if (SERVER_CACHE_SCOPES[family] === "shared") continue;`. The directory most likely
   to be largest, because every repository on the machine feeds it, can never shrink. What someone would
   see: temp usage climbing for months while the reclaim log reports healthy counts, and a Go module cache
   that is only ever cleared by a reboot or by hand.
5. **The per-run cap starves the families declared last, and a quit mid-sweep leaves a torn cache.** The
   `if (stale.length >= limit) return stale;` check sits in the inner key loop while the outer loop is
   `Object.entries(SERVER_CACHE_DIRECTORIES)` in declaration order, so 24 stale `kakapo-rust` keys mean
   `java`, `kotlin`, `ruby` and `php` are never even read — and the sweep runs once per launch, not on an
   interval. Separately, because app-main `.unref?.()`s the timer, an app quit during the async
   `rm(..., { recursive: true, force: true })` is not waited on: the directory survives half-deleted with a
   fresh mtime, so it never looks stale again and never gets reported as reclaimed. What someone would see:
   PHP and Ruby caches that grow forever on a machine with many Rust worktrees, and one project whose
   language server loads a truncated index and answers nonsense that no rebuild ever clears.

## 3. What I could not determine

- **The producer side, which is most of the risk.** I never see who calls `serverCacheDirectory` or
  `markServerCacheUsed`, with what `base`, or at what moment — start-up only, or on every request. Whether
  the mtime is actually refreshed by use is the difference between risk 2 being theoretical and being a
  weekly data-loss bug, and I cannot tell from these lines.
- **Whether anything creates these directories at all yet.** If this change only adds the convention and the
  spawn code lands separately, the sweeper is harmless and inert; if the spawn code already existed with
  other names, the tables are a guess about an existing layout. Nothing in front of me distinguishes those.
- **`repositorySymbolCacheFile`.** It is imported from `./workspace-data.js` and never shown, so I cannot say
  whether two repositories can collide on one file, whether worktrees still share, or whether anything
  migrates or deletes the caches at the old `commonGitDir` path.
- **Whether this compiles.** `status.indexedFiles` and `status.reusedFiles` are read in `onStatus`; I cannot
  see the analysis status type, so I do not know if those fields exist or if `?? 0` is covering an
  always-undefined read. Same for whether `commonGitDir` is still used elsewhere in `app-main.ts` after
  being dropped from the import.
- **Why 30 days, 24 per run, and 20 seconds.** No measurement of real cache sizes or of how long a sweep
  takes is anywhere in the change, so I cannot judge whether 24 deletions is a cheap tick or a multi-second
  stall 20 seconds into launch, nor whether the OS clears this temp directory on a cycle shorter than 30
  days — in which case the window can never be reached and the whole sweeper is unreachable code.
- **Any test or run.** The reading order says no changed test names for either file, and I have no test
  results, no diagnostics, and no run of the app, so every claim above is read off the text. The options
  bag (`base`, `now`, `limit`) is clearly shaped for a test; whether one exists, I cannot see.
- **The missing context around the diff.** No commit message or PR text, so the reason Go is exempt from
  reclaiming — deliberate because it is always in use, or an oversight — is not available to me, and that is
  the single answer that would most change my ranking.
- **Concurrency between instances.** If two windows or two app instances launch within the same 20 seconds,
  two sweeps run over the same tree; whether that is tolerated (it probably is, `force: true`) or whether a
  half-deleted directory is then read as live, I cannot determine without the server start-up path.
