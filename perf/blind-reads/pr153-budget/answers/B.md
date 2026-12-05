# Reader B — pr153-budget

## 1. What this change does

It is two edits to one file, `src/viewer/07-comments.js` (+90 −91, net one line), and they both serve the
same surface: the merged hand-off panel that turns review comments into a prompt for an agent.

The larger edit deletes the markdown round-trip. Before, the merged document was authored in a Markdown
editor and read back: `mergedCommentSections(kind, markdown)` re-parsed the document, matching
`### <path>#L<line>` headings against comments through `mergedLabelKey`, a reconcile function (its header is
above the screen, around old line 720) compared each section's body to `comment.text`, treated an emptied
body as a deletion and returned `{changed, hadComments, remaining}`, and `removeMergedCommentSection` spliced
a section out of the markdown. All three are gone, along with the two comments describing what made that
round-trip fragile: the editor escaping emphasis characters inside a heading (`__init__` coming back as
`**init**`) and a lossy editor read that could wipe every comment at once, which the reconcile function had
an explicit all-or-nothing guard against.

In their place the document becomes generated, one-way. `mergedBlocks()` returns an array of
`{prose, items}`: a questions block (`mergePromptFor('q')` plus the open `kind === 'q'` comments) first so
the agent answers before it edits, then a change-requests block whose prose is
`mergePromptFor('plan') + '\n\n' + mergePromptFor('c')`; a kind with nothing open is omitted entirely, and
if neither kind has anything one empty block is returned so the panel is still a typeable scratch surface.
`buildMergedText()` loses its `kind` parameter (the removed body still read
`kind === 'q' ? t('merged.qHeading') : t('merged.cHeading')`) and now walks `mergedBlocks()`, skipping the
empty block, printing each block's prose then `### <label>` and the verbatim `comment.text` per item. A new
`mergedCardHtml(comment)` renders each comment as a read-only card reusing threadHtml's
`.mc-card/.mc-card-head/.mc-kind/.mc-target/.mc-card-body` classes, plus `.mc-merged-card`,
`data-comment-seq`, `tabindex="-1"` and `role="button"`, with no reopen or delete buttons. The stated reason
the round-trip can go is that comment text is now never typed into the document: cards render `comment.text`
and read and write straight through `reviewComments`, so there is nothing to reconcile.

The smaller edit is the safety net that the new flow needs. `navigateToCommentAndEdit(seq)` is added: it is
`navigateToComment` plus the known-missing-file prune branch, and inside the one `requestAnimationFrame`
after `openSourceFile` it sets `composerState` (kind, path, line, code, anchorCode, from, to, side, plus
`editSeq: seq` and `editText: c.text`) and calls `refreshComments()`, so the merged panel's Enter navigates
and lands in the edit composer in one keystroke. Because that puts deletion one Backspace from where Enter
drops you, comment removal becomes undoable: `var commentUndoStack = []`, a new `removeComments(seqs)` that
pushes the whole removed batch (capped at 20 entries) before filtering `reviewComments` and saving,
`deleteComment` reduced to `removeComments([seq]); refreshComments()`, and `undoLastCommentRemoval()` which
pops a batch, returns `false` on an empty stack so the caller can decline to swallow ⌘Z, otherwise
`concat`s the batch back, saves, refreshes, toasts `comment.restored` / `comment.restoredMany` and returns
`true`.

The thing to hold in your head while merging it: the window lists exactly one changed file, and this file's
own new comments name four collaborators — `05-keymap.js` for ⌘Z, `08-dock.js` for
`openMergedView`/`currentMergedText`, `10-source-view.js` for the composerState shape, and `viewer.css` —
none of which appear in the change. Both halves of this edit depend on code that is not here.

## 2. What might break

1. **The merged dock still calls what this file deleted, or calls `buildMergedText` the old way.**
   Where: the deleted `mergedCommentSections`, the reconcile function around old lines 720–748 and
   `removeMergedCommentSection`, and the arity change of `buildMergedText` (now zero-arg, was passed a
   `kind`); the callers named in the new prose are `openMergedView` / `currentMergedText` / the dock's close
   path in `08-dock.js`, and "Copy all" and "Send to terminal". These slices are concatenated into one
   script, so a reference to a deleted name is a runtime error at call time, not a load error. What you
   would see: opening the merged panel, or closing it, logs `mergedCommentSections is not defined` in the
   renderer and the panel is blank or refuses to close, and edits made in it vanish with no message; or, if
   only the arity is wrong, the panel that used to show one kind now shows both — or shows the whole
   document twice, once per kind tab, questions appearing under change requests.

2. **Three new string keys, and no file changed to define them.**
   Where: `t('comment.restored')` and `t('comment.restoredMany')` in `undoLastCommentRemoval`, and
   `mergePromptFor('plan')` in the `if (cItems.length)` branch of `mergedBlocks` — `'plan'` is a third key
   beside the existing `'q'` and `'c'`. What you would see: the undo toast reads the raw key
   `comment.restored`, or is blank, or is English in the Korean locale; and the change-requests block of the
   hand-off document begins with `undefined` followed by a blank line before the contract prose — and that
   string is what Copy all puts on the clipboard and Send to terminal hands an agent.

3. **⌘Z, and the new cards, may be wired to nothing.**
   Where: `undoLastCommentRemoval` and `mergedCardHtml` have no caller anywhere in this change, and the
   window's own reading-order line for this file says `commentUndoStack: nothing in this project calls it`;
   the comments point the wiring at `05-keymap.js` ("Cmd/Ctrl+Z, see 05-keymap.js") and `08-dock.js`, neither
   of which is in the changed-file list. What you would see: delete a comment by accident — the exact
   accident the new flow creates and this code exists to cover — press ⌘Z, and nothing happens: no toast, no
   restored card, the comment is gone from disk. And the merged dock keeps painting its old editable
   markdown surface instead of the new read-only cards, which is also how risk 1 shows up.

4. **Nothing invalidates the undo stack, and undo restores by `concat`.**
   Where: `undoLastCommentRemoval`'s `reviewComments = reviewComments.concat(batch)`, against the removal
   paths that bypass `removeComments` — `removeCommentsForPaths([c.path])` inside `navigateToComment`
   (lines 695–698) and the prune pass at lines 156–159. Those drop comments without pushing a batch, and
   nothing clears `commentUndoStack` when comments are pruned or when the comparison is reloaded. What you
   would see: after the prune drops comments for files the revision no longer has, ⌘Z puts one back with a
   "restored" toast and saves it, then it disappears again the moment you click it or reopen the window — a
   restore that does not stay restored. Separately, because the batch is appended rather than put back where
   it was, a restored comment appears at the bottom of the comment list and of the merged document instead of
   in its old position, wherever the panel renders in `reviewComments` order rather than sorting.

5. **`navigateToCommentAndEdit` borrows timing from a function that needed less of it.**
   Where: the single `requestAnimationFrame` after `openSourceFile(c.path)`, inside which it calls
   `setSourceCursor`, assigns `composerState` and calls `refreshComments()`. The comment claims it reuses
   `navigateToComment`'s exact timing, but `navigateToComment` only has to move a caret, while this has to
   find a composer anchor row that `openSourceFile` may not have painted one frame later. What you would see:
   Enter on a merged card jumps to the right line but no composer opens, or opens empty, intermittently and
   on large files while working on small ones. The same literal is the second exposure: if
   `editCommentInRow`'s composerState carries a field this object literal omits, saving the composer writes a
   new comment at that line instead of editing the one you opened, leaving two.

## 3. What you could not determine

- **Whether the other half of the feature is in this change at all.** The decisive question for my top three
  was one find-usages each on `buildMergedText`, `mergedCommentSections`, `removeMergedCommentSection`,
  `undoLastCommentRemoval` and `mergedCardHtml`. The window gave me that reach signal for exactly one symbol,
  `commentUndoStack`, and the changed-file list has exactly one row. I cannot tell whether `08-dock.js`,
  `05-keymap.js`, `10-source-view.js`, the locale table and `mergePromptFor`'s key table were edited in a
  sibling commit, are already prepared for this, or were simply forgotten — and that distinction is the whole
  difference between "ships fine" and "the merged panel throws on open".
- **The removed functions' headers.** The reconcile function's signature and name are above the top of the
  removed region (the screen starts mid-body at `if (!items.length) return { changed: false, ... }`), so I am
  inferring from its body that it took `(kind, markdown)` and was the dock's close/sync handler, and
  inferring the old `buildMergedText(kind)` parameter from the `t('merged.qHeading')` line in its removed
  body. If either inference is wrong, risk 1 is mis-aimed.
- **`deleteCommentsInRow`.** The new prose says it removes every comment on a row in one Backspace and is the
  reason `removeComments` takes a batch, but the function is not in the diff. So I cannot tell whether row
  deletion now routes through `removeComments` (undoable — but does that caller still call
  `refreshComments()`, which `removeComments` deliberately does not?) or still filters `reviewComments`
  itself, in which case the batch undo has no batch producer and row deletes are not undoable.
- **Whether `refreshComments` sorts.** That single fact decides whether the `concat` in
  `undoLastCommentRemoval` is harmless or visibly reorders the panel, and I never see that function.
- **Failure modes of the two lookups.** Whether `t()` on a missing key returns the key, falls back to
  English, or returns empty, and whether `mergePromptFor` throws or returns `undefined` for an unknown
  `'plan'`, decides whether risk 2 is an ugly string or an exception that kills the whole document.
- **`composerState`.** Whether it is a hoisted `var` visible across slices or a `let` in another slice, and
  the full field list `editCommentInRow` writes, which I would need to confirm this object literal is
  complete.
- **Coverage.** The reading order says there are no changed test names for this file and no test file appears
  in the change, and I had no test run, no language-server diagnostics and no compile. Every runtime error I
  predict above is a prediction. What I most wanted was the test that pinned the deleted all-or-nothing wipe
  guard — the removed code documented a real failure (the editor returning rendered plain text) and that
  guard is now gone on the argument that no write-back path remains, which is precisely the claim one file
  cannot establish.
- **Existing stored comments.** `mergedBlocks` filters on `!c.addressed` and `mergedCardHtml` interpolates
  `comment.seq` straight into an attribute; I cannot see `saveComments`'s schema or a migration, so I do not
  know whether `addressed` is always present or `seq` always numeric in state written by older versions.
- **One determinable oddity I could not judge.** `buildMergedText` skips the empty block, so with nothing
  open it returns the empty string, where the old version printed a heading. Whether "Copy all" then puts
  nothing on the clipboard silently depends on a caller I cannot see.
