# pr126 — reader A

## 1. What this change does

It collapses three separate stores for "things written about this review" into one file, and makes a
reply a first-class record instead of a field.

Before: reviewer comments lived in the app's settings blob (`persistSave(COMMENTS_KEY, ...)`), an agent's
answer was a field *on* the question (`c.answer` / `c.answeredAt`, pushed in by `applyAnswersUpdate` from
`answers.json`), and an agent's unprompted explanation was a third thing entirely (`annotations.json`,
rendered by `23-annotations.js` through `annotationsThreadHtml` / `annotationsAt` / `sortedAnnotations`).
Three shapes, three poll timers, three sync paths.

After: one append-oriented JSONL file per worktree at `.git/.../kakapo/comments.jsonl`, holding one
`ThreadRecord` per turn — `id`, optional `re` (parent), optional `by` ("me" or "agent"), optional
`kind` ("q" | "c" | "note"), anchor fields, `text`. A question, an answer, an Explain note and a
follow-up to any of them are the same record; the only thing that distinguishes an answer from a
question is `by` and `re`.

The machinery, file by file:

- **`src/comments-file.ts` (new).** `commentsFilePath` (delegates to `kakapoGitDataFile`, so it is inside
  `.git/`: untracked by construction, but still reachable by a cwd-sandboxed agent, and `undefined`
  outside a git repo). `readThread` parses line-by-line and keeps only objects with a finite `id`, so one
  half-written line costs one record. `writeThread` rewrites the file with a four-line `#` header that
  documents the format to the agent. `fileSignature` is mtime+size, used to gate read+parse so an idle
  poll tick is one `stat`. `registerCommentsIpc` adds `kakapo:comments-read` (returns path, exists,
  records, plus `legacyNotes` read out of `annotations.json` *only when the new file does not exist yet*)
  and `kakapo:comments-write` (the renderer sends its whole list plus `knownMaxId`; main re-reads the file
  and re-appends anything with a higher id, so an answer that landed a moment earlier is not overwritten).
  `syncCommentsFile` pushes the whole list to the renderer on `kakapo:comments-update` when the signature
  moves.
- **`src/app-main.ts`.** Pure substitution: two imports, two `register*Ipc` calls, two timer sets, and six
  `WinState` fields (`answersFile/answersFileSig/answersTimer/lastAnswers`, `annotationsTimer/annotationsSig/annotationNotes`)
  become one import, one registration, one timer (`commentsTimer`, still independent of `--watch`) and
  three fields (`commentsFile`, `commentsSig`, `commentsTimer`). Same lifecycle hooks as before: armed in
  `armWatchTimers` with one immediate sync, cleared in `clearWatchTimers`, path set at boot and re-set
  (with `commentsSig = undefined`) when a window is pointed at another repo.
- **`src/viewer/07-comments.js`.** The record<->comment mapping (`commentToRecord` / `recordToComment` /
  `threadFromRecords`), where defaults and anything a reply inherits from its parent are omitted so an
  agent's reply line is just `{id, re, by, text}`. `saveComments` now does both: `persistSave` (still the
  only store for a browser/static build or a non-git folder) and `saveThread`, debounced 250 ms.
  `applyThreadRecords` is a full swap — the file wins — and recomputes `commentSeq` from the records.
  `loadThread` runs at load: if the file exists it wins outright; if not, the existing comments are
  migrated, each old `c.answer` is turned into what it always was (a reply record with `by: "agent"`,
  `re: <question's seq>`), and `legacyNotes` become `kind: "note"` comments. Rendering splits
  `threadHtml`'s inline markup into `reviewerCardHtml` and dispatches `c.by === 'agent' ? agentCardHtml(c)
  : reviewerCardHtml(c)`, so `commentAnswerHtml` / `agentBodyHtml` / the notes-first block all go away.
  `hasAgentReply(c)` replaces every `c.answer` truth test. F8's two lists become one
  (`sortedNavThread` is now just `sortedNavComments`), `relevantLines` drops its `annotationLines` call,
  and `gotoComment` no longer needs its "a note has no seq" branch. The hand-off document keeps its
  shape but now leads each heading with the id the agent replies to (`### #<seq> ...`) and labels whose
  words each quoted turn is; `answersChecklistItems` and `syncAnswersChecklist` are deleted, because the
  agent's output is an appended line rather than a filled-in checklist.

Net: −2 poll timers, −2 IPC modules, −1 persisted shape, and "answered" becomes a derived question
instead of stored state.

## 2. What might break

1. **Ids are minted from the same number by two writers, and the loser is deleted silently.**
   `addComment` (07-comments.js) does `commentSeq += 1`, and the agent is told by the `HEADER` in
   comments-file.ts to use `"highest id + 1"` *of the file*. The reviewer's new comment is not in the file
   until `saveThread`'s 250 ms debounce fires, so both sides routinely pick the same number. Then
   `saveThread` sends `knownMaxId: commentSeq`, and `kakapo:comments-write` keeps only
   `record.id > knownMaxId` — so the agent's record at exactly that id is filtered out and erased by the
   full `writeThread`. The same handler is a read-then-rewrite, so any line appended between its
   `readThread` and its `writeThread` is lost whatever its id. And `applyThreadRecords` re-derives
   `commentSeq` from `max(seq)` of whatever the push contained, so after deleting the newest comments the
   next one reuses their ids and an older `re:` points at the wrong card.
   What you would see: an agent answer that is visibly in `comments.jsonl` never appears, or appears once
   and is gone after you touch any comment, with nothing logged; or two cards numbered the same, where
   deleting one deletes the other; or (via `recordToComment`'s fallback when `byId[record.re]` is missing)
   an answer rendered as a card on an empty path at line 1.

2. **The renderer half of this change refers to names that are not in these three files.**
   `threadHtml` calls `agentCardHtml(c)` with no `typeof` guard (unlike its guarded `syncRail` and
   `refreshCommentsWhenNotTyping` calls), `loadThread` assigns `annotationsPath`, and every entry point
   is gated on `window.kakapoComments` — a bridge for three brand-new channels (`kakapo:comments-read`,
   `-write`, `-update`) that no preload file in this change exposes. In the other direction,
   `applyAnswersUpdate`, `answersChecklistItems`, `commentAnswerHtml`, `agentBodyHtml` and
   `openAnnotationReplyComposer` are deleted while the comments they leave behind name callers outside
   this change (`08-dock.js` writes the answers checklist when the prompt is sent; the agent card's own
   Reply button was the only caller of `openAnnotationReplyComposer`).
   What you would see, depending on which side is stale: the whole feature is a silent no-op — comments
   still save to localStorage, agent answers never arrive, no error anywhere — because every guard fails
   closed; or a `ReferenceError` on the first agent card that kills the comment layer for that file; or
   Reply on an agent card does nothing; or "send to terminal" throws on a deleted function / invokes a
   channel main no longer registers.

3. **A push is a full swap, so it eats edits that have not flushed yet.** `saveThread` waits 250 ms;
   `window.kakapoComments.onUpdate` → `applyThreadRecords(payload.records)` replaces `reviewComments`
   outright with the disk list and then `persistSave`s it. A comment added or edited inside that window is
   replaced by a list that does not contain it, and the pending flush then writes that list back.
   What you would see: the comment you just typed disappears at the exact moment the agent's answer
   appears — and it is gone from localStorage too, so a reload does not bring it back.

4. **Serialization collapses `code` and `anchorCode`, and the unchanged remap above line 114 now walks
   records it was never written for.** `commentToRecord` writes one `anchor` (from `c.anchorCode`);
   `recordToComment` sets `code` and `anchorCode` to that same string and calls
   `anchorLinePresent(path, anchor, anchor)`, where every other call site passes two different values —
   so the distinction the comment at line 315 describes ("the line I commented on changed" vs "this
   old-side anchor was never in the working tree") cannot survive a restart. Separately, migrated
   replies and notes enter `reviewComments` with `anchorCode: ''` and `anchorPresent: false`, and the
   function ending at 07-comments.js:114 (`if (!changed) return; saveComments(); refreshComments();`)
   remaps that whole array by anchor text.
   What you would see: after a relaunch, a comment on a removed line is marked stale/moved when it was
   not before (or stops being marked when it should be); after a watch rebuild, an agent's answer jumps
   to another line or detaches from the question it answers.

5. **An agent's turn can go nowhere with nothing saying so.** `readThread` keeps a record only when
   `Number.isFinite(record.id)`, so `"id":"9"`, a pretty-printed object spread over lines, or a trailing
   comma loses the whole turn in a `catch {}`; the renderer's own `threadFromRecords` is laxer
   (`Number.isFinite(Number(record.id))`), so the two readers do not even agree on what counts. Nothing
   in this change updates the prose handed to the agent (`mergePromptFor`), which must now name
   `comments.jsonl` instead of `answers.json`. And `writeThread` truncates in place with no temp-file
   rename, so a crash mid-write costs the whole conversation — the one failure the JSONL rationale at the
   top of comments-file.ts says this format prevents.
   What you would see: the agent says it answered, the file contains the answer, the app shows nothing.

## 3. What I could not determine

- **Whether the preload exposes `window.kakapoComments`.** No file in `files.md` is a preload, and
  there is no find-usages here, so I cannot tell whether risk 2 is the whole change failing closed or a
  non-issue. Same question for whether `kakapoAnswers` / `kakapoAnnotations` were withdrawn: if they
  still exist, their channels are no longer registered (`registerAnswersIpc` / `registerAnnotationsIpc`
  are gone from app-main.ts) and an invoke on them now rejects.
- **What `agentCardHtml` is.** It is called but not defined here, and `23-annotations.js` is not in the
  change. I cannot tell whether it is a new per-card renderer, or the old per-*note* renderer being fed a
  comment object — which would read `note.*` fields that happen to overlap and wire its Reply button to
  the `openAnnotationReplyComposer` this change deletes.
- **The first 109 lines of 07-comments.js are folded**, and they contain the anchor-remap function that
  risk 4 turns on. I also could not read `anchorLinePresent`, `commentsAt`, `sortedNavComments`,
  `navigateToComment(InDiff)`, `commentKindIcon/Label`, `persistSave`, `commentTargetLabel`, or who owns
  `annotationsPath`, `reviewComments` and `commentSeq` (whether they are `var`/`let`, i.e. whether
  `reviewComments = next` in `applyThreadRecords` is even visible to the other slices, and whether any
  slice holds a reference to the replaced array).
- **Whether the old modules are dead or deleted.** `answers-ipc.ts` and `app-annotations-ipc.ts` are no
  longer imported, but a removed import is not a removed file; I cannot see whether they still exist, and
  if they do, whether anything else still registers their channels.
- **Nothing migrates `answers.json` itself.** The migration folds in `annotations.json` and the `answer`
  field on already-saved comments. If an answer ever lived only in `answers.json` without having been
  applied into the saved comment list, it is dropped — and I cannot check whether the old
  `applyAnswersUpdate` path guaranteed that mirroring for every answer, including ones written while the
  app was closed.
- **The numbers that size every race above.** `WATCH_INTERVAL_MS` is referenced in app-main.ts but not
  shown, so I do not know whether the window between an agent append and the push is 250 ms or 5 s
  against the 250 ms save debounce.
- **Whether two windows can hold the same worktree.** If they can, both read `exists: false` at boot and
  both migrate and both rewrite the full list, which duplicates the legacy notes and makes the last
  writer win. `app-main.ts` keys state per `webContents.id` and nothing here keys by root.
- **Whether any of this is covered by a test.** No test file is in the change, no test results, no
  diagnostics; the JSONL round trip (`commentToRecord` → `writeThread` → `readThread` →
  `recordToComment`) is exactly the kind of thing I would want to see asserted before believing the
  omit-when-inherited encoding is lossless.
- **What the base revision's `kind` values were.** `recordToComment` defaults an agent reply's `kind`
  from its parent, so an answer to a change request becomes `kind: "c"`, and I cannot see whether
  anything downstream (counts, icons, the Explain rail, `mergePromptFor`) treats a `"c"` card as a
  request regardless of `by`.
