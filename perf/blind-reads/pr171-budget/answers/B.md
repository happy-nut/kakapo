# Reader B — pr171-budget

**1. What this change does.**

It adds a janitor for the on-disk caches kakapo's bundled language servers keep in the OS temp
directory, and wires that janitor to run once, shortly after the app starts.

The new file `src/server-cache.ts` (86 lines, all new) is meant to be the one place that knows where
those caches live. Two parallel tables keyed by language family: `SERVER_CACHE_DIRECTORIES` maps a
family to a directory name under the temp dir (`go → kakapo-go`, `rust → kakapo-rust`,
`java → kakapo-jdtls`, `kotlin → kakapo-kotlin`, `ruby → kakapo-sorbet`, `php → kakapo-phpactor`),
and `SERVER_CACHE_SCOPES` says whether that family's cache is shared across every checkout (`go`
only) or one per worktree (all five others). `serverCacheKey` turns that into a leaf name: the
literal `"shared"` for a shared family, otherwise the first 16 hex characters of sha256 of the
resolved root path — so two worktrees of one repository get separate caches and the same worktree
gets the same cache on every launch. `serverCacheDirectory` joins base + directory name + key and
throws if the family has no declared directory. `markServerCacheUsed` is the write side of the
liveness signal: it creates the directory and stamps its mtime to now. Nothing in the material I was
shown calls any of those three, and the window's own reading order says of `ServerCacheScope`
"nothing in this project calls it".

The reaping half is mtime-based and bounded. `reclaimableServerCaches` walks the directory table,
skips any family whose scope is `"shared"`, lists the key directories under each remaining family
directory, and collects those whose own top-level mtime is older than 30 days, stopping at 24
candidates per run. `reclaimServerCaches` `rm -rf`s each candidate and returns the ones it removed.
Every failure at every level — `readdirSync`, `statSync`, `rm` — is swallowed by a bare `catch`.

The wiring in `src/app-main.ts` is five lines plus an import and a constant: 20 seconds after the
first window is created (`SERVER_CACHE_RECLAIM_DELAY_MS = 20_000`), `reclaimServerCaches()` is
called with no arguments — so against `tmpdir()`, 30 days, 24 per run — and writes one line to
stderr if it removed anything. The rejection handler is an empty function and the timer is
`unref`'d, so it can neither crash the app nor keep it alive.

Two edits in `app-main.ts` have nothing to do with cache reclaim and ride along in the same change:
the `analysis-status` perf mark gains `indexedFiles` and `reusedFiles`, and `symbolCacheFile` stops
deriving a path from the repository's common git dir (`commonGitDir(root).replace(/[\\/]\.git$/, "")`,
deleted) and delegates to `repositorySymbolCacheFile(app.getPath("userData"), root)`. No test name
changed in either file, so nothing in this change asserts the 30-day cutoff, the 24-per-run bound,
the key derivation, or that the directory table matches the directories the servers actually use.

**2. What might break.**

1. **It can delete the cache of a server that is running right now — in exactly the case the feature
   exists for.** Where: the new `setTimeout` callback at the end of the app-ready block in
   `src/app-main.ts`, together with the single staleness test `info.mtimeMs < cutoff` in
   `reclaimableServerCaches` (`src/server-cache.ts`). The candidate list is built from mtime alone;
   nothing excludes the key belonging to a root a window currently has open, and the timer fires
   unconditionally 20 s after launch. Reopening a project you last read more than 30 days ago is
   both the case this janitor is for and the case where that project's own cache is stale — so
   unless `markServerCacheUsed` is guaranteed to have run for this launch strictly before the 20 s
   mark, the janitor removes the directory the freshly started server is indexing into. What someone
   would see: the first open after a long gap never finishes indexing or starts over from scratch,
   go-to-declaration and find-usages answer nothing for that language, and the stderr line still
   says it reclaimed a cache.

2. **A partial delete makes the leak permanent and silent.** Where:
   `reclaimServerCaches`'s `try { await rm(directory, { recursive: true, force: true }); } catch { }`,
   read together with the mtime test above. `force: true` only ignores missing paths; it does not
   make an unwritable subtree removable, and `rm` can fail partway for several ordinary reasons
   (read-only directories inside a package or module cache, EPERM, something holding a path).
   Removing entries updates the key directory's own mtime, so a half-finished delete makes that
   directory look brand new — it will not be a candidate again for 30 days, and each further attempt
   refreshes it again. Nothing is logged and the directory is not added to `reclaimed`, so the count
   under-reports. What someone would see: temp usage that never comes back no matter how often the
   app restarts, and a half-emptied cache that the server still opens and trusts — which surfaces as
   wrong or missing navigation answers, i.e. as a navigation bug nobody will trace back to disk.

3. **The largest cache is the one it never touches, and the per-run budget is spent in table order.**
   Where: two lines in `reclaimableServerCaches` — `if (SERVER_CACHE_SCOPES[family] === "shared") continue;`
   and `if (stale.length >= limit) return stale;` inside
   `for (const [family, directory] of Object.entries(SERVER_CACHE_DIRECTORIES))`. First, `go` is the
   only shared family, which makes `kakapo-go/shared` the one directory every repository on the
   machine writes into and therefore the likeliest to be huge, and it is skipped unconditionally:
   nothing in this change ever reclaims it, and `markServerCacheUsed` on it has no reaper. Second,
   the early `return` leaves the loop in declaration order, so a family listed earlier with 24 or
   more stale keys consumes the whole budget on every run; `ruby` and `php`, last in the table, are
   examined only on a run where `rust`, `java` and `kotlin` together have fewer than 24 stale keys.
   What someone would see: `kakapo-go` and `kakapo-phpactor` still sitting in the temp directory
   months later while the log reports reclaims at every launch — a feature that reports success and
   recovers little of the disk it was added to recover.

4. **Two tables keyed by a bare string, with nothing keeping them in step.** Where:
   `SERVER_CACHE_DIRECTORIES` and `SERVER_CACHE_SCOPES`, and their three readers `serverCacheKey`,
   `serverCacheDirectory` and the loop in `reclaimableServerCaches`. A family present in
   DIRECTORIES but missing from SCOPES is not an error: the lookup is `undefined`, which is not
   `"shared"`, so it silently becomes per-worktree, gets a hashed key and becomes sweepable. A family
   present in SCOPES but missing from DIRECTORIES makes `serverCacheDirectory` throw
   `no language-server cache directory is declared for "<family>"`. What someone would see, the next
   time a language is added: either that language re-indexes from scratch in every worktree and
   nobody notices, or opening a project of that language throws out of whatever calls
   `serverCacheDirectory` — a window whose analysis never starts, and an unhandled rejection rather
   than a message if that caller is not awaited.

5. **The two unrelated edits in `app-main.ts` move a cache and change a measurement.** Where:
   `symbolCacheFile(root)` (the deleted `commonGitDir(...)` line against the new
   `repositorySymbolCacheFile(app.getPath("userData"), root)`), and the new `indexedFiles` /
   `reusedFiles` fields on the `analysis-status` mark in `makeAnalysis`'s `onStatus`. The old body
   keyed the symbol cache off the repository's common git dir with `.git` stripped — a path every
   worktree of one repository shares. The new one keys it off userData plus `root`. If
   `repositorySymbolCacheFile` keys on `root`, sibling worktrees stop sharing the symbol index. What
   someone would see: switching to a sibling worktree re-scans symbols instead of reusing them, so
   the first open of each worktree is slow again, and every symbol cache written at the old path is
   orphaned where this change's sweeper will never look (it only walks `tmpdir()`). The perf fields
   are the same hazard in miniature: if the status object does not declare them the file does not
   compile, and if it does, two marks changed meaning with nothing in this change reading them.

**3. What you could not determine.**

- **Who calls the write side, and when.** I never saw a caller of `markServerCacheUsed`,
  `serverCacheDirectory` or `serverCacheKey`. That single fact decides risks 1 and 3: whether the
  mtime is refreshed on every open (making the 30-day rule mean "unused for 30 days") or only on
  cache creation (making it mean "created 30 days ago", which deletes caches in daily use), and
  whether the touch is ordered before the 20-second timer or races it. I wanted the call site and
  the `await` chain around it.
- **Whether the names in `SERVER_CACHE_DIRECTORIES` are the directories the servers really use.**
  If the launch code spells one differently, or passes a `base` other than `tmpdir()` (the parameter
  exists, so something passes it), the sweep walks empty directories forever while the real caches
  grow. The only observable is a stderr count, so this failure is invisible. I wanted every caller
  of these exports and the server spawn code.
- **Whether `rm` can actually fail on these trees.** I could not look at what a bundled server
  writes into its cache — specifically whether any of it is read-only, which is what turns risk 2
  from a theory into the normal case. I wanted one `ls -lR` of a real cache, or the server's own
  docs.
- **Whether `markServerCacheUsed` touching only the top-level directory is enough.** If a server
  writes exclusively into subdirectories, the parent mtime stops advancing and the stat in
  `reclaimableServerCaches` reads a live cache as idle. I wanted the on-disk layout, which the
  window cannot show me.
- **`repositorySymbolCacheFile`'s body** (in `workspace-data.ts`, not in this change): whether it
  keys on `root` or on something worktree-shared, and therefore whether risk 5 is real. Also whether
  `commonGitDir` now has any caller left, which would be one go-to-declaration keystroke the
  transcript cannot give me.
- **Whether the status type carries `indexedFiles` and `reusedFiles`.** This is a compile question
  and I had no compiler, no language-server diagnostics and no build output.
- **Whether anything tests this at all.** The reading order says no changed test names in either
  file, and I could not see the test tree, so I cannot tell whether an existing test already pins
  the key derivation, the 30-day cutoff or the 24-per-run bound — or whether 86 new lines ship
  unasserted.
- **Nothing was truncated by the budget here** (the two files' 101 changed lines fit inside the 150
  shown), so my gaps are all "outside these two files", not "past my page". What I am missing is the
  rest of each file, the commit message and pull-request text that would say why the symbol-cache
  and perf-mark edits are in this change, and any run of anything.
