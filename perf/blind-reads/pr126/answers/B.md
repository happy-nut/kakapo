# Reader B — pr126

**1. What this change does.**

It collapses three separate review stores into one file. Before this change a review conversation lived in
three places with three shapes: the reviewer's own comments in the app's settings blob (the renderer's
`persistSave(COMMENTS_KEY, …)`), an agent's answers in `answers.json` (`answers-ipc.ts`), and an agent's
unprompted "Explain" notes in `annotations.json` (`app-annotations-ipc.ts`). After it, all of them are one
append-ordered list of `ThreadRecord`s in `.git/[worktrees/<name>/]kakapo/comments.jsonl`, one JSON object per
line, with a `#` header that documents the format to whatever agent opens it.

The machinery is in three parts. A new main-process module `src/comments-file.ts` owns the file: `readThread`
(per-line `JSON.parse`, skipping `#` lines and dropping any single line that fails to parse), `writeThread`
(header plus every record, one `writeFileSync`), `fileSignature` (mtime+size, used to gate polling), and two
IPC handlers — `kakapo:comments-read` returns `{path, exists, records, legacyNotes}`, and
`kakapo:comments-write` takes the renderer's whole list plus a `knownMaxId` and re-appends anything on disk
with a higher id, so saving a comment cannot swallow an answer an agent appended a moment earlier. The
arrived records go back to the renderer in the reply. `syncCommentsFile` polls the signature and pushes
`kakapo:comments-update` with the full list on change.

`src/app-main.ts` is just the wiring: one `commentsFile`/`commentsSig`/`commentsTimer` triple on `WinState`
replaces the five fields the answers and annotations pollers used, `registerCommentsIpc` replaces two
registrations, and `armWatchTimers`/`clearWatchTimers`/`activateWorkspace`/`bootWindow`/the repo-switch path
each lose a pair of calls and gain one. Still one timer at `WATCH_INTERVAL_MS`, still independent of
`--watch`, still only for the visible workspace.

`src/viewer/07-comments.js` is where the model actually changes. A comment grows `by: 'me' | 'agent'` and
loses `answer`/`answeredAt`: an answer is now a comment by the agent with `replyTo` pointing at the question,
and an Explain note is a comment with `kind: 'note'` and `by: 'agent'`. So `commentAnswerHtml`,
`agentBodyHtml`, `applyAnswersUpdate` and `answersChecklistItems` are gone, `threadHtml` picks
`agentCardHtml(c)` or the extracted `reviewerCardHtml(c)` per card, `hasAgentReply()` replaces every
`c.answer` test, the F8 nav list is just `sortedNavComments()` because there is no second list to merge, and
`mergedBlocks` filters out `by === 'agent'` so an agent's own cards are never requests sent back to it. The
hand-off document now leads each item with `### #<seq>` because that id is what an agent writes `"re"`
against. `commentToRecord`/`recordToComment` are the round-trip, and they compress: a reply omits `path` and
`line` and inherits its parent's. On startup `loadThread()` reads the file; if it exists the file wins
outright, and if it does not, the existing settings-blob comments (with each `answer` field promoted to a
real agent reply) plus `legacyNotes` from `annotations.json` are folded in and written once.

The judgement call worth knowing about: the file, not the app, is the source of truth, and every update is a
full swap of `reviewComments` plus a mirror write to the old localStorage key as a fallback for
browser/static builds and non-git folders.

**2. What might break.**

1. **Nothing in this change defines `window.kakapoComments`.** `src/viewer/07-comments.js` depends on
   `window.kakapoComments.read/.write/.onUpdate`, and the channels behind them (`kakapo:comments-read`,
   `kakapo:comments-write`, `kakapo:comments-update`) are new in this change, so no pre-existing preload can
   be exposing that object. The change is three files and none of them is a preload. Every use site is
   guarded (`if (!(window.kakapoComments && typeof ….read === 'function')) return;`), so this does not throw —
   it goes quiet. What someone would see: open a repo, no `comments.jsonl` is ever created, the migration in
   `loadThread()` never runs, an agent's appended answer never appears, and — because `relevantLines()` lost
   its `annotationLines(path, set)` call and `threadHtml()` lost `annotationsThreadHtml(path, line)`
   unconditionally — Explain notes that used to render in the diff are simply no longer drawn. Comments still
   work, through localStorage only, and the whole feature this change is for is inert with no error anywhere.
2. **The deleted renderer functions and the removed main-side handlers still have callers in files this
   change does not touch.** `answersChecklistItems()` is documented in the very comment being deleted as
   written "again when the prompt is sent (08-dock.js)"; `applyAnswersUpdate(items)` existed only to be
   called by whatever subscribes to `kakapo:answers-update`; `openAnnotationReplyComposer(path, line)` existed
   only to be called by a click handler on an agent note. All three are deleted here, and `08-dock.js` and
   `23-annotations.js` are not in the change. On the main side, `registerAnswersIpc` and
   `registerAnnotationsIpc` are no longer called, so the `kakapo:answers-*` / annotations channels have no
   handler. What someone would see: `Uncaught ReferenceError: answersChecklistItems is not defined` the moment
   they press "Send to terminal"/copy the hand-off, with the prompt not sent; or a rejected `invoke` with
   "No handler registered for 'kakapo:answers-write'" from the same path; or a dead click on an Explain note's
   reply affordance.
3. **An empty or unparsable file erases the review, including the fallback copy.** `applyThreadRecords` takes
   the file as truth with no floor under it: `reviewComments = next` and then
   `persistSave(COMMENTS_KEY, reviewComments)`. `readThread` returns `[]` for a file that exists but yields no
   parsable line, and `syncCommentsFile` pushes whatever `readThread` returns as soon as mtime+size change.
   An agent that writes the file as one pretty-printed JSON document, or as a JSON array, or that truncates it
   mid-rewrite despite the "APPEND only" header, produces exactly that. The same path is taken on startup:
   `loadThread()` branches on `result.exists`, not on whether any record came back, so a header-only file (and
   `writeThread` is happy to write one, since the migration branch calls `saveThread()` even when `migrated`
   is empty) sends `applyThreadRecords([])`. What someone would see: every comment and answer in the review
   disappears at once, in every open window on that worktree, and restarting does not bring them back — the
   renderer's next `saveThread()` writes the empty list back over the file, and the localStorage mirror was
   already overwritten.
4. **Two writers allocate ids independently, and one of them is a read-modify-write.** The renderer's
   `addComment` does `commentSeq += 1` from its own in-memory maximum; the header tells the agent to use
   `highest id + 1` from the file. A comment typed before the agent's line has been polled in gives both
   writers the same id. Then in `kakapo:comments-write`, `arrived = readThread(file).filter(r => r.id >
   knownMaxId)` drops the agent's record (its id is not *greater* than the id the renderer just minted), and
   `writeThread` truncates the file over it. Separately, that handler reads and then rewrites the whole file,
   so an `O_APPEND` write landing between the two is lost outright. What someone would see: an answer that was
   visibly in `comments.jsonl` is gone after they add or edit any unrelated comment; or two cards share a
   `data-seq`, and Reply/Delete/`navigateToCommentInDiff` act on whichever `reviewComments.find` hits first.
5. **`threadHtml` calls `agentCardHtml(c)` with no guard, in a file where every other cross-slice call has
   one.** The code being deleted guarded exactly this: `typeof annotationsAt === 'function'`,
   `typeof sortedAnnotations === 'function'`, and `agentBodyHtml`'s fallback for "browser/static builds
   without it". The new line is bare. What someone would see: in a build where `23-annotations.js` is not
   loaded, the first agent card in a thread throws inside `threadHtml` and the comment layer stops rendering
   for that file — no cards, no composer, no reply stub, while the reviewer's own comments are still in the
   store.

**3. What you could not determine.**

- Whether any preload exposes `window.kakapoComments` with `read`/`write`/`onUpdate`, which is the whole of
  risk 1. No file list entry for a preload, and no find-usages to ask who produces that global.
- Whether `08-dock.js` still calls `answersChecklistItems()`, whether anything still calls
  `applyAnswersUpdate`/`openAnnotationReplyComposer`, and whether `window.kakapoAnswers` is still exposed and
  now invoking channels with no handler. Risk 2 is entirely an inference from the deleted comments' own prose.
- What `agentCardHtml(c)` expects and returns, whether it is always loaded with `07-comments.js`, and whether
  `23-annotations.js` still owns a separate annotation store that is now written by nobody and read by nobody.
- Whether deleting a comment deletes its replies. `commentToRecord` omits `path`/`line` on a reply and
  `recordToComment` inherits them from `byId[record.re]`, so a reply whose parent is gone from the file
  reloads as `path: ''`, `line: 1`. I could not tell whether that state is reachable.
- Whether `c.code` and `c.anchorCode` are ever different values. The record stores one `anchor`, and
  `recordToComment` assigns it to both and calls `anchorLinePresent(path, anchor, anchor)`, where `addComment`
  calls `anchorLinePresent(path, anchorCode, code)` with two. If they can differ, a comment's
  anchor-moved/anchor-missing flag can change across a restart.
- What `kakapoGitDataFile(root, name)` returns, and for which repo shapes it returns `undefined` — bare repo,
  linked worktree, submodule, `.git` file rather than directory. The whole store silently degrades to
  localStorage wherever it does.
- Whether anything else reads the old `COMMENTS_KEY` blob or `answers.json`, and whether `answers.json` and
  `annotations.json` are ever deleted after migration. Nothing here deletes them, so if `comments.jsonl` is
  ever removed by hand the legacy notes are folded in a second time with fresh ids.
- Whether `reviewComments` is read, or `saveComments()` fired by the rebuild remap pass, before the async
  `loadThread()` resolves — that ordering decides whether migration can be skipped on a workspace that had
  both old stores.
- No test result, no run, and no diagnostics: I could not check that `WinState`'s now-optional `commentsSig`
  type-checks against the required `commentsSig?: string` in `CommentsIpcState`, nor that the migration path
  has ever executed once against a real pre-unification workspace.
- The comment above `armWatchTimers` still describes "the agent-answers sync, and the Explain annotations
  poll" and "one immediate answers sync", and `hasAgentReply` claims "directly, or further down its chain"
  while only testing direct children. I could not tell whether those are stale prose or a hint that a second
  commit was meant to follow.
