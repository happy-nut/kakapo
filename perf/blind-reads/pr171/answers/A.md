# pr171 — reader A

## 1. What this change does

It gives the language-server caches a declared home and an expiry, and it changes how the symbol cache is
keyed.

The new `src/server-cache.ts` is a table plus four functions. Two tables: `SERVER_CACHE_DIRECTORIES` maps
six language families (go, rust, java, kotlin, ruby, php) to a directory name under the OS temp directory,
and `SERVER_CACHE_SCOPES` says, per family, whether that cache is shared by every checkout (`go`) or kept per
worktree (the other five). `serverCacheKey` turns that policy into a path segment: the literal `"shared"` for
a shared family, otherwise the first 16 hex characters of a SHA-256 of `resolve(root)`.
`serverCacheDirectory(family, root, base = tmpdir())` joins the two and throws if the family is not in the
table. `markServerCacheUsed(directory)` is the "last used" stamp: `mkdir -p` then `utimes` to now, all errors
swallowed. Then the sweep: `reclaimableServerCaches` walks the table, skips shared families outright, reads
each family directory, and collects every entry that is a directory whose own `mtime` is older than 30 days,
stopping at 24 entries per run; `reclaimServerCaches` `rm -rf`s each of those and returns the list it actually
removed, swallowing per-directory failures.

`src/app-main.ts` does three things. It wires the sweep: 20 s (`SERVER_CACHE_RECLAIM_DELAY_MS`) after the
first window is created it calls `reclaimServerCaches()` fire-and-forget, logs a count to stderr when the list
is non-empty, ignores rejection, and `unref?.()`s the timer so it never holds the process open. It swaps the
symbol-cache path: `symbolCacheFile` used to derive a shared root by taking `commonGitDir(root)` and stripping
a trailing `/.git` (with a `shared || root` fallback), then call `workspaceSymbolCacheFile`; it now calls a new
`repositorySymbolCacheFile(app.getPath("userData"), root)` and the two old imports are dropped. And the
analysis status pushed out of `createAnalysis` gains two counters, `indexedFiles` and `reusedFiles`, both
`?? 0`.

So: a reaper for per-worktree server caches, a single-source-of-truth table for where those caches live, and a
re-keying of the symbol cache whose actual rule now lives in a file this change does not show. There is no
test file in the change, and nothing in these two files calls `markServerCacheUsed`, `serverCacheKey` or
`serverCacheDirectory`.

## 2. What might break

1. **The sweep's "unused for 30 days" is a directory mtime, and nothing in this change maintains it.**
   `reclaimableServerCaches` in `src/server-cache.ts` judges staleness by `info.mtimeMs < cutoff` on the key
   directory itself. A directory's mtime moves only when its own entries are created, removed or renamed, not
   when files inside it or in nested subdirectories are rewritten in place, which is exactly how an index
   store behaves once it is warm. `markServerCacheUsed` exists to paper over this, and it is not called from
   either file here, so the whole sweep rests on a call site that may not exist or may not be on every path
   that uses a cache. What someone would see: a project they use every week suddenly re-indexing from cold
   after about a month, with the long first-open stall that implies, and `rm -rf` landing on a cache a running
   server is mid-write into when the sweep fires 20 s after launch while the first window is still indexing —
   from the user's side, a server that goes quiet (declaration/usages stop answering) or dies shortly after
   app start.
2. **The symbol cache is re-keyed by a function that is not in this change, and two behaviours were dropped
   on the way.** `symbolCacheFile` in `src/app-main.ts` previously resolved the *common* git directory and
   stripped `/.git`, which is what made all worktrees of one repository share one symbol cache file, and it
   had a `shared || root` fallback for the case where `commonGitDir` returned nothing. Both the strip and the
   fallback are gone from the visible code; whether `repositorySymbolCacheFile` reproduces them cannot be read
   here. What someone would see, depending on which part it drops: a freshly created worktree re-indexing
   everything instead of reusing its sibling's analysis (a silent performance regression nobody files as a
   bug); or, if the path merely moved, every existing user's cache orphaned on upgrade — one slow first open
   and a pile of dead files in userData; or, if there is no fallback, opening a folder that is not a git
   repository failing or writing to a nonsense path during window creation.
3. **The sweep's own accounting means disk may never actually come back.** Two rows in
   `reclaimableServerCaches`: `if (SERVER_CACHE_SCOPES[family] === "shared") continue;` excludes `go` — the
   one cache every project on the machine shares and therefore the one most likely to be the biggest — from
   reclamation forever; and `if (stale.length >= limit) return stale;` spends the 24-per-run budget in
   `Object.entries` order, so a user with many stale rust keys starves java, kotlin, ruby and php, and the
   sweep runs only once per app launch. What someone would see: `[kakapo] reclaimed 24 language-server caches`
   on launch after launch, the temp directory still growing, and `kakapo-go` never shrinking at all.
4. **A partial delete makes a cache immortal.** `reclaimServerCaches` uses `rm(dir, {recursive, force})` and
   swallows the throw. `force` suppresses missing-file errors; it does not chmod, so a tree containing
   read-only files (a dependency cache is a normal place to find them) fails part-way through — and the
   deletion that did happen bumps the directory's mtime to now, so the half-emptied leftover is never stale
   again. The failure is also invisible: the directory is not pushed onto `reclaimed`, so the log undercounts
   rather than reporting it. What someone would see: a permanently growing stump in `kakapo-rust` or
   `kakapo-jdtls` that no later run ever touches, and no message saying why.
5. **`serverCacheDirectory` throws for any family not in the six-row table.** The `if (!directory) throw`
   turns a table miss into an exception at whatever call site asks for a path, and the table covers six
   families while the app plainly supports more. What someone would see: opening a project in an unlisted
   language failing at server start — a dialog or a dead analysis pane — where it previously worked, and only
   for that language, which makes it look like a language-support bug rather than a cache-path one.

## 3. What you could not determine

- **Whether anything calls `markServerCacheUsed`, and where.** It is exported and unused in these two files.
  Risk 1 is either a serious bug or a non-issue depending entirely on that call site being on every path that
  touches a cache, and I had no find-usages to ask.
- **Whether anything calls `serverCacheDirectory` / `serverCacheKey` at all**, and with which family strings.
  If nothing does yet, the table and the throw are inert and only the sweep is live; if something does, I
  cannot see whether the families it passes are the six declared.
- **What the cache paths were before.** The module is new and nothing is removed from any spawn site in this
  diff, so I cannot tell whether this change moves existing cache directories (orphaning whatever is already
  in tmpdir, with no one-time migration anywhere here) or merely names paths that were already in use.
- **What `repositorySymbolCacheFile` actually computes** — whether it resolves the common git directory,
  whether it strips `.git`, whether it falls back for a non-git root, and whether the path it returns equals
  the old one for an existing user. Also whether `commonGitDir` and `workspaceSymbolCacheFile` still have
  other callers or are now dead; `src/git.ts` and `src/workspace-data.ts` are not in this change.
- **Whether `status` really carries `indexedFiles` and `reusedFiles`.** The `?? 0` means a producer that was
  never taught to emit them yields a readout that is permanently zero, and I cannot see the producer or
  whether any renderer reads the two new fields.
- **Whether `SERVER_CACHE_SCOPES` is true.** That go is safe to share across every checkout and rust is not
  is asserted by a table, not established by anything I can read, and nothing here shows each server actually
  being pointed at `serverCacheDirectory(...)` by a flag or an environment variable.
- **Whether `tmpdir()` is private enough for a shared key.** `kakapo-go/shared` is one fixed path; I cannot
  tell whether two app versions, two checkouts of differing vintage, or two users on one machine collide
  there.
- **Whether roots arrive already canonicalised.** `serverCacheKey` hashes `resolve(root)`, not a real path, so
  a symlinked checkout, or a differently-cased path on a case-insensitive filesystem, would key to a second
  cache; whether callers pass canonical paths is not visible.
- **Whether 20 s is long enough** to clear the first window's own indexing, and whether 30 days / 24 per run
  were chosen against any measurement. No test, bench or run output accompanies the change.
- **Whether anything bounds total cache size.** The policy here is age-only; a month of heavy use inside the
  window is unbounded, and I could not check for a size-based limit elsewhere.
