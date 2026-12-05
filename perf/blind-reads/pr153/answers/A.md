# Reader A — `pr153`

## 1. What this change does

This rewrites how the "merged" review panel relates to the comment store in `src/viewer/07-comments.js`,
and adds an undo for comment deletion. Three things happen in one file.

**The merged prompt stops being an editable Markdown document and becomes read-only cards.** The old design
treated the merged panel as a two-way projection: `buildMergedText(kind)` rendered one document per kind
(plan contract for `c`, the per-kind agent contract, a `merged.qHeading`/`merged.cHeading` section heading,
then `### <target label>` + body per comment), and `mergedCommentSections`/`mergedLabelKey`/
`reconcileMergedComments`/`removeMergedCommentSection` parsed that document back, matched `###` headings to
comments on an emphasis-stripped key, wrote edited prose back into `comment.text`, and deleted comments whose
section had been removed or emptied — with a guard that refused the all-or-nothing wipe when a lossy editor
read returned no recognizable sections. All four of those functions are deleted. In their place,
`mergedBlocks()` returns the panel's data shape directly: one block per kind that has open (not `addressed`)
comments, questions first, each block carrying its contract prose plus its items, and a single empty block
when nothing is open. `buildMergedText()` loses its `kind` parameter and just concatenates those blocks into
one unified hand-off string, skipping the empty block. `mergedCardHtml(comment)` renders a comment as a
non-editable `.mc-card.mc-merged-card` (`tabindex="-1"`, `role="button"`, `data-comment-seq`) reusing the
same classes the diff/source thread already uses. Net effect: comment text no longer round-trips through
Markdown at all, so the whole reconcile path and its lossy-read guard are gone — and so is the ability to
edit or delete a comment by editing the merged document.

**Deletion gets a session-only undo.** `removeComments(seqs)` is the new single remove path: it collects the
matching comments, pushes the whole batch onto a new `commentUndoStack` (capped at 20 by `shift()`), filters
them out of `reviewComments`, and saves. `deleteComment(seq)` is now just `removeComments([seq])` +
`refreshComments()`. `undoLastCommentRemoval()` pops a batch, `concat`s it back, saves, refreshes, toasts
`comment.restored`/`comment.restoredMany`, and returns `false` when the stack is empty so a key handler can
decline to swallow the key.

**Enter on a merged card both navigates and opens the editor.** `navigateToCommentAndEdit(seq)` copies
`navigateToComment`'s body — known-missing path check, `openSourceFile`, one `requestAnimationFrame`, then
`setSourceCursor` — and additionally assigns the global `composerState` with `editSeq`/`editText` set, then
calls `refreshComments()` so the edit composer is rendered and focused at the destination.

The remaining edit is the comment block above `commentKindIcon`, which drops the sentence tying the pencil
path to the activity-rail button.

Reviewing it: the file is internally coherent, but it is one file. Every new entry point here
(`undoLastCommentRemoval`, `navigateToCommentAndEdit`, `mergedCardHtml`) has no caller inside the change, and
every deleted function had none inside the change either. The merge decision is really about the other half.

## 2. What might break

1. **The deleted merged-Markdown functions still have callers, and nothing here updates them.**
   `src/viewer/07-comments.js`, the removed `mergedLabelKey` / `mergedCommentSections` /
   `reconcileMergedComments` / `removeMergedCommentSection` block (old lines around the `function
   reconcileMergedComments(kind, markdown)` and `removeMergedCommentSection(kind, markdown, seq)` bodies). All
   four are plain file-scope functions reached by global name, and the surviving comment at the new
   `buildMergedText` names `openMergedView`/`currentMergedText` in `08-dock.js` as the live renderer. That
   file is not in the change. What you would see: closing or syncing the merged panel throws
   `ReferenceError: reconcileMergedComments is not defined` in the renderer — the panel does not close, the
   keystroke appears dead, and anything queued after the throw (a save, a refresh) does not run, so the edit
   the user just made is silently lost. Same for a per-section delete calling `removeMergedCommentSection`.

2. **`buildMergedText` changed arity and output; its unchanged callers still pass a kind.** Same file,
   `buildMergedText()` and the `mergedBlocks()` it calls. The old function branched on `kind` for the plan
   contract and pushed `t('merged.qHeading')`/`t('merged.cHeading')`; the new one ignores any argument and
   emits both blocks with no kind heading at all (those two i18n keys are now unreferenced here). The new
   comment itself names "Copy all's default, 'Send to terminal', and tests" as callers, and no test file is in
   the change. What you would see: a per-kind copy or send puts the questions *and* the change requests (plus
   the plan contract) on the clipboard; the handed-off document has two contract paragraphs and a flat run of
   `### path#Lline` headings with nothing separating questions from change requests; and any test asserting
   on `buildMergedText('q')` fails on text that no longer exists.

3. **Empty state now produces an empty document.** Same file: `mergedBlocks()` pushes
   `{ prose: '', items: [] }` when neither kind has open comments, and `buildMergedText`'s first line in the
   `forEach` is `if (!block.prose && !block.items.length) return;` — so that block prints nothing and the
   function returns `''`. The old `buildMergedText(kind)` still emitted the plan contract, the agent contract
   and the section heading with zero items. What you would see: with no open comments (or all of them
   `addressed`), "Copy all" copies an empty string and "Send to terminal" sends a blank payload, where it used
   to send the agent contract. The comment two lines above explicitly wants the empty block kept "so the panel
   isn't a dead surface", and this guard throws it away for the string path.

4. **The undo is not wired and its batching premise is not in the change.** Same file,
   `undoLastCommentRemoval()` and `removeComments(seqs)`. Its own comment says "Cmd/Ctrl+Z, see 05-keymap.js"
   and "deleteCommentsInRow removes every comment on a row in one Backspace"; neither `05-keymap.js` nor
   `deleteCommentsInRow` is in this change, and `removeComments` is brand new, so no existing code can be
   handing it a multi-seq batch. What you would see: Cmd+Z after deleting a comment does nothing at all (and
   `removeComments`'s stack silently grows); or, once something does call it, a Backspace that removed three
   comments from one row needs three Cmd+Z presses, since each `deleteComment` pushed its own one-element
   batch — or none of them is restorable, if `deleteCommentsInRow`/`removeCommentsForPaths` still filter
   `reviewComments` themselves instead of going through `removeComments`. Two smaller tails on the same
   function: `concat(batch)` re-appends, so a restored comment comes back at the end of `reviewComments` and
   shows up at the bottom of its row or list rather than where it was; and the toast calls
   `t('comment.restored')` / `t('comment.restoredMany')`, keys no locale table in this change defines, so the
   toast reads as the raw key or blank.

5. **`navigateToCommentAndEdit` sets the global `composerState` on a one-frame bet and never clears it.**
   Same file, inside the `requestAnimationFrame` callback. It reuses `navigateToComment`'s timing, but that
   function only moved a cursor; this one needs the destination row to exist for `refreshComments()` to
   attach a composer. If `openSourceFile(c.path)` has not finished materialising a file that was not already
   open, the composer never appears — and `composerState` is left set with `editSeq`/`editText`, with no
   escape path in this function. What you would see: Enter on a card jumps to the line with no editor open;
   then the next comment the user starts anywhere is in edit mode for the old comment, so saving it
   overwrites that comment's text instead of creating a new one. (A stale `editSeq` is a data-loss shape, not
   just a cosmetic one.)

## 3. What you could not determine

- **Whether anything still calls the four deleted functions.** No find-usages, no symbol index, and
  `08-dock.js` is not in the material. This is the single fact that decides risk 1, and I could not get it.
- **Whether the three new entry points have callers yet.** `undoLastCommentRemoval`, `navigateToCommentAndEdit`
  and `mergedCardHtml` are each called from nowhere in this diff. I cannot tell whether `05-keymap.js` /
  `08-dock.js` were already converted in an earlier commit on the same branch (in which case risks 1 and 4
  mostly evaporate) or whether this is half a feature. There is no commit message, branch name or PR
  description to say, and I was told not to assume either way.
- **Every caller of `buildMergedText`, and what each passed.** I know only what its new comment claims.
  I also cannot see whether a per-kind copy/send control exists in the UI.
- **Whether `deleteCommentsInRow` and `removeCommentsForPaths` route through `removeComments`.** Neither is in
  the diff; the first is only named in a comment, the second is called at line 712. Without them I cannot
  confirm the "one undo restores exactly what one deletion removed" claim the new code is built on.
- **Whether `comment.restored` and `comment.restoredMany` exist in the locale tables**, and what `t()` does
  with a key it does not have (returns the key, empty string, or throws).
- **Whether `commentKindHtml` exists.** `mergedCardHtml` calls it; the file shows me `commentKindLabel` and
  `commentKindIcon` and then folds 40 lines where it probably lives. Same for `escapeHtml` and `showToast`.
- **Whether `.mc-merged-card` has any CSS.** Its comment says that class "carries the selection/keyboard
  behavior"; no stylesheet is in the change, so a selected card may show no selection at all.
- **What `composerState`'s full shape is in `10-source-view.js`**, i.e. whether `editCommentInRow` sets
  fields this literal omits, and whether anything resets it on navigation or Escape.
- **Whether `openSourceFile` is synchronous.** Risk 5 hangs entirely on that, and there is no way to run it.
- **Whether `reviewComments`' array order is load-bearing** for rendering order, for `seq` assignment, or for
  the persisted file, which is what decides whether undo's `concat` is a real defect or cosmetic.
- **Whether `seq` arrives as a number or a string.** `mergedCardHtml` writes `data-comment-seq`, and both
  `removeComments` (`indexOf`) and `navigateToCommentAndEdit` (`x.seq === seq`) are strict; if a handler reads
  the attribute without coercing, Enter on a card returns silently. I cannot see the handler.
- **Whether losing in-place editing of comment text in the merged panel was intended.** It is a user-visible
  capability removal, and the deleted code's unusually detailed comments (the `__init__` → `**init**`
  round-trip, the all-or-nothing wipe guard) read like scars from past bugs. With no PR description I cannot
  tell whether this was a deliberate simplification or an accidental regression of hard-won behavior — nor
  whether tests that pinned those two scars still exist and now fail.
