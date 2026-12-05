# pr153 — reader B

## 1. What this change does

It rewrites what the "merged prompt" panel is, and adds two conveniences to comment handling. All of it is
in one viewer slice, `src/viewer/07-comments.js`.

Before, the merged prompt was an **editable Markdown projection** of the review comments, one document per
kind. `buildMergedText(kind)` rendered the contract prose, a kind heading, then `### <location>` + body per
comment; on the way back, `reconcileMergedComments(kind, markdown)` re-parsed that text, matched `###`
headings to comments through `mergedLabelKey` (which stripped `\ * _` so a path like `__init__` still matched
after the editor normalized emphasis), copied edited prose onto `comment.text`, deleted comments whose
section had gone, and refused the all-or-nothing wipe when the editor handed back unrecognizable text.
`removeMergedCommentSection` cut one section out of the Markdown.

After, the panel is **not a text projection at all**. The new `mergedBlocks()` returns data instead: one
block per kind that has open (not `addressed`) comments, questions first, change requests prefixed with the
plan contract, and a single empty block when nothing is open so the panel is still a scratch surface. The
dock renders each block's prose as its own editable surface plus one **read-only** card per comment from the
new `mergedCardHtml()`, which reuses the diff view's `.mc-card`/`.mc-kind`/`.mc-target`/`.mc-card-body`
classes minus the reopen/delete buttons. `buildMergedText()` loses its `kind` parameter and flattens every
block into one string for Copy all, Send to terminal and tests. Because comment bodies now read and write
straight through `reviewComments`, the entire Markdown round trip goes away — that is essentially all 91
removed lines: the parser, the label-key stripping, the lossy-read guard, the per-section delete.

Two new behaviours replace what the editable document used to provide. `navigateToCommentAndEdit(seq)` is
Enter on a card: open the source file, move the cursor, then set `composerState` with `editSeq`/`editText` so
the edit composer lands open on that comment — a copy of `navigateToComment`'s body plus the composer
assignment, including its one-`requestAnimationFrame` timing. And removal gets a session-only undo:
`removeComments(seqs)` becomes the single removal path, pushing the whole removed batch onto
`commentUndoStack` (capped at 20), `deleteComment(seq)` is now a wrapper over it, and
`undoLastCommentRemoval()` concats the last batch back, saves, refreshes, toasts, and returns `false` on an
empty stack so the keymap can decline to swallow Cmd/Ctrl+Z.

Net for the merger: the panel's editing surface shrinks to "contract prose editable, comment bodies
read-only, edit and delete happen at the source", a fragile Markdown parser disappears, and **the whole
feature's other half is not in this change** — the dock, the keymap and the locale tables have to already
match, and nothing here lets me check that.

## 2. What might break

1. **The deleted cross-file API: `reconcileMergedComments`, `removeMergedCommentSection`,
   `mergedCommentSections`, `mergedLabelKey` in `07-comments.js`.** Four functions whose only plausible
   callers are in the dock, and no file but this one is in the change. If a call site survived, the
   panel-close or delete-section handler throws `ReferenceError: reconcileMergedComments is not defined` and
   stops there. What you would see: close the merged panel and the prose you just typed is gone, or the
   panel refuses to close, with nothing on screen to say why — the error is in the console and the rest of
   that handler (saving, refreshing) never runs.

2. **`buildMergedText()` dropped its `kind` parameter.** JS ignores extra arguments, so a surviving
   `buildMergedText('q')` raises no error and now returns *both* kinds: questions, then the plan contract,
   then the change requests. What you would see: Copy all or Send to terminal from a questions context
   pastes change requests and a "plan first, decompose into verifiable steps" contract into an agent that
   was only supposed to answer questions — silently, and the only alarm is a test that asserted a
   questions-only prompt.

3. **The undo stack's restore, `undoLastCommentRemoval` / `commentUndoStack`.** `reviewComments.concat(batch)`
   re-adds the stored objects with no check that the seq is still free and no re-sort. Three symptoms, in
   order of how much they cost: if new comments take their `seq` from the live array (max+1 or length+1),
   a comment created after a deletion can claim the freed seq, and undo then produces two cards with the
   same `data-comment-seq` — `reviewComments.find(x => x.seq === seq)` picks whichever is first, so editing
   one card rewrites the other and Backspace deletes the wrong one; a restored comment appears at the end of
   any list that renders array order rather than sorting by path and line; and if `removeCommentsForPaths`
   (called at line 712, body folded) now routes through `removeComments`, an *automatic* purge of a missing
   file occupies the undo slot, so Cmd+Z after an accidental Backspace restores comments for a file that is
   not there instead of the one you just lost.

4. **The new `t()` keys, in `undoLastCommentRemoval`: `showToast(t('comment.restored' |
   'comment.restoredMany'))`.** Two keys this file did not use before, and no locale table is in the change.
   This is the most certain item on the list and I rank it fourth only because it is cosmetic: what you
   would see is an undo toast reading `comment.restored`, or an empty toast, in one or both languages.
   `merged.qHeading` and `merged.cHeading` are now unreferenced here, so the same table may be left with two
   dead keys.

5. **The merged document's content, `buildMergedText`.** Two regressions visible in the diff alone. The
   kind headings are gone — the old body pushed `t('merged.qHeading')`/`t('merged.cHeading')`, the new one
   pushes nothing — so questions and change requests now run together in one document as bare
   `### <location>` items with no boundary but the contract prose, and an agent can read a question as a
   task. And when nothing is open, `mergedBlocks()` returns the empty scratch block, `buildMergedText` skips
   it, and the function returns `''`: Copy all copies nothing and Send to terminal sends an empty prompt
   where it used to send the agent contract.

## 3. What you could not determine

- **Whether anything outside this file still calls the four removed functions, or calls `buildMergedText`
  with a kind.** No find-usages, no symbol index, and the dock/keymap files are not in the change. This one
  gap is why risks 1, 2 and 4 are risks at all rather than facts.
- **Whether the three new entry points are wired.** `undoLastCommentRemoval`, `mergedCardHtml` and
  `navigateToCommentAndEdit` have no caller inside this file; the comments say Cmd/Ctrl+Z lives in
  `05-keymap.js` and the dock in `08-dock.js`. If this file is the whole change, the advertised undo, the
  Enter→navigate+edit, and the cards do not exist while the old editable projection is already gone. I also
  could not check whether the keymap honours the `false` return as the comment promises.
- **How `seq` is allocated for a new comment**, and whether it can collide with a seq sitting on the undo
  stack. The allocator is in a folded region.
- **What `removeCommentsForPaths` does now** — whether it was rewired through `removeComments` (so automatic
  purges are undoable, and compete for the slot) or still filters on its own (so they are not).
- **Whether `reviewComments` is ever reloaded or replaced wholesale during a session** — `saveComments()` is
  the only persistence I can see, and a reload would leave stack entries pointing at objects the file no
  longer has.
- **Whether `comment.kind` is validated when comments are loaded.** `mergedCardHtml` interpolates it
  unescaped into `class="mc-card mc-merged-card mc-<kind>"` and `comment.seq` unescaped into
  `data-comment-seq="…"`, while the label and the body go through `escapeHtml`. If a stored kind can be any
  string, that is attribute injection in the dock; if it is validated at the boundary, it is nothing. I
  cannot see the loader.
- **The shape `composerState` actually needs.** The new copy sets kind, path, line, code, anchorCode, from,
  to, side, editSeq, editText; `editCommentInRow` and whoever reads `composerState` are in
  `10-source-view.js`, which is not here, so a field this copy omits would show up as a composer that opens
  with something missing.
- **Whether `showToast` and `t` are reachable from this slice at that point** — the load order of the
  concatenated viewer slices is not visible.
- **What the old behaviour was worth to anyone.** No test results, no base label, no PR description, no
  commit message: I cannot tell whether a test asserted the per-kind document and the headings, nor whether
  this is one commit of a series whose siblings fix risks 1 to 4.
