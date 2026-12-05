# src/viewer/07-comments.js

777 lines — +90 −91.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 161 unchanged lines folded ⋯
    162 │   return reviewComments.filter(function (c) { return c.path === path && c.line === line; });
    163 │ }
    164 │ function commentKindLabel(kind) {
    165 │   return kind === 'q' ? t('comment.kind.q') : t('comment.kind.c');
    166 │ }
    167 │ // Monochrome inline icons for the two comment kinds: a help-circle for questions, a pencil for change
-       │ // requests (the pencil path matches the activity-rail "c" button). No emoji, no color — stroke=currentColor
-       │ // so the kind pill stays monotone (.mc-kind in viewer.css); the icon, not the color, distinguishes q vs c.
+   168 │ // requests. No emoji, no color — stroke=currentColor so the kind pill stays monotone (.mc-kind in
+   169 │ // viewer.css); the icon, not the color, distinguishes q vs c.
    170 │ function commentKindIcon(kind) {
    171 │   var path = kind === 'q'
    172 │     ? '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.3a2.7 2.7 0 0 1 5.2 1c0 1.8-2.6 2.4-2.6 2.4"/><line x1="12" y1="16.7" x2="12.01" y2="16.7"/>'
    173 │     : '<path d="M14.5 5.5l4 4"/><path d="M4.5 19.5l1-4 10-10 3 3-10 10z"/>';
    174 │   return '<svg class="mc-kind-ic" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
    175 │ }
        ⋯ 40 unchanged lines folded ⋯
    216 │   var c = reviewComments.find(function (x) { return x.seq === seq; });
    217 │   if (!c) return;
    218 │   var trimmed = String(text || '').trim();
    219 │   if (trimmed) { c.text = trimmed; saveComments(); }
    220 │   else { deleteComment(seq); }
    221 │ }
+   222 │ // Session-only undo stack for comment removal (Cmd/Ctrl+Z, see 05-keymap.js). Deletion became one keystroke
+   223 │ // away from the merged panel's Enter->navigate+edit flow, so an accidental Backspace at the destination
+   224 │ // needs a safety net. Each entry is the full batch removed together (deleteCommentsInRow removes every
+   225 │ // comment on a row in one Backspace), so one undo restores exactly what one deletion removed.
+   226 │ var commentUndoStack = [];
+   227 │ function removeComments(seqs) {
+   228 │   var removed = reviewComments.filter(function (c) { return seqs.indexOf(c.seq) !== -1; });
+   229 │   if (!removed.length) return;
+   230 │   commentUndoStack.push(removed);
+   231 │   if (commentUndoStack.length > 20) commentUndoStack.shift();
+   232 │   reviewComments = reviewComments.filter(function (c) { return seqs.indexOf(c.seq) === -1; });
+   233 │   saveComments();
+   234 │ }
    235 │ function deleteComment(seq) {
-       │   reviewComments = reviewComments.filter(function (c) { return c.seq !== seq; });
+   236 │   removeComments([seq]);
+   237 │   refreshComments();
+   238 │ }
+   239 │ // Cmd/Ctrl+Z outside any native text-editing surface: restore the last removed comment(s). Returns false
+   240 │ // (a no-op) when the stack is empty, so the caller can decide not to swallow the key in that case.
+   241 │ function undoLastCommentRemoval() {
+   242 │   var batch = commentUndoStack.pop();
+   243 │   if (!batch || !batch.length) return false;
+   244 │   reviewComments = reviewComments.concat(batch);
    245 │   saveComments();
    246 │   refreshComments();
+   247 │   showToast(t(batch.length > 1 ? 'comment.restoredMany' : 'comment.restored'));
+   248 │   return true;
    249 │ }
    250 │ 
    251 │ function sourceRowLineOf(node) {
    252 │   var el = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
    253 │   var row = el && el.closest ? el.closest('.source-row') : null;
    254 │   if (!row) return null;
        ⋯ 442 unchanged lines folded ⋯
    697 │     refreshComments();
    698 │     return;
    699 │   }
    700 │   openSourceFile(c.path);
    701 │   requestAnimationFrame(function () { setSourceCursor(c.path, Math.max(0, (Number(c.from) || c.line || 1) - 1), 0, true, -1); });
    702 │ }
-       │ 
-       │ // The merged prompt is an editable projection of the review comments. Its level-three location headings are
-       │ // stable identities, so editing the prose below one updates the original comment and removing a section (or
-       │ // leaving its body empty) removes the original comment. Agent-contract prose above the review section stays a
-       │ // free-form, copy-only part of the merged document.
-       │ // The merged prompt round-trips through a Markdown editor that escapes/normalizes emphasis characters inside
-       │ // the `### @path#Lline` heading — a path's `__init__` comes back as `**init**`, `_runtime` as `\_runtime`.
-       │ // Match headings to comments on a key with those markers stripped so a location label survives the round-trip;
-       │ // without this a path containing `_` or `*` fails to match, and the first comment swallows the rest of the
-       │ // document into its text (and the unmatched ones get deleted).
-       │ function mergedLabelKey(s) {
-       │   return String(s == null ? '' : s).replace(/[\\*_]/g, '');
-       │ }
-       │ function mergedCommentSections(kind, markdown) {
-       │   var items = reviewComments.filter(function (comment) { return comment.kind === kind; });
-       │   var byLabel = {};
-       │   items.forEach(function (comment) {
-       │     var key = mergedLabelKey(commentTargetLabel(comment));
-       │     if (!byLabel[key]) byLabel[key] = [];
-       │     byLabel[key].push(comment);
-       │   });
-       │   var lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
-       │   var sections = [];
-       │   lines.forEach(function (line, index) {
-       │     var match = /^###\s+(.+?)\s*$/.exec(line);
-       │     // The production Tiptap editor returns Markdown. The lightweight browser/test fallback can return
-       │     // rendered plain text, so accept the exact visible location label too; arbitrary prose cannot match.
-       │     var key = mergedLabelKey(match ? match[1] : line.trim());
-       │     var queue = byLabel[key];
-       │     if (!queue || !queue.length) return;
-       │     sections.push({ comment: queue.shift(), startLine: index, endLine: lines.length, text: '' });
-       │   });
-       │   sections.forEach(function (section, index) {
-       │     section.endLine = sections[index + 1] ? sections[index + 1].startLine : lines.length;
-       │     section.text = lines.slice(section.startLine + 1, section.endLine).join('\n').trim();
+   703 │ // Merged-panel Enter on a selected comment card: navigate to the comment's source location AND land
+   704 │ // straight in its edit composer, combining what "Navigate" + a manual "E" press would do separately.
+   705 │ // Reuses navigateToComment's exact timing (one requestAnimationFrame after openSourceFile) and
+   706 │ // editCommentInRow's composerState shape (10-source-view.js) — refreshComments() already retry-focuses
+   707 │ // the composer textarea itself, so no extra focus plumbing is needed here.
+   708 │ function navigateToCommentAndEdit(seq) {
+   709 │   var c = reviewComments.find(function (x) { return x.seq === seq; });
+   710 │   if (!c) return;
+   711 │   if (commentFileIsKnownMissing(c.path)) {
+   712 │     removeCommentsForPaths([c.path]);
+   713 │     refreshComments();
+   714 │     return;
+   715 │   }
+   716 │   openSourceFile(c.path);
+   717 │   requestAnimationFrame(function () {
+   718 │     setSourceCursor(c.path, Math.max(0, (Number(c.from) || c.line || 1) - 1), 0, true, -1);
+   719 │     composerState = {
+   720 │       kind: c.kind, path: c.path, line: c.line, code: c.code, anchorCode: c.anchorCode,
+   721 │       from: c.from, to: c.to, side: c.side, editSeq: seq, editText: c.text,
+   722 │     };
+   723 │     refreshComments();
    724 │   });
-       │   return { lines: lines, sections: sections };
    725 │ }
    726 │ 
-       │ function reconcileMergedComments(kind, markdown) {
-       │   // Addressed comments are not rendered into the merged text, so they must be excluded here too — otherwise
-       │   // reconcile would see them "missing" from the markdown and delete them.
-       │   var items = reviewComments.filter(function (comment) { return comment.kind === kind && !comment.addressed; });
-       │   if (!items.length) return { changed: false, hadComments: false, remaining: 0 };
-       │   var parsed = mergedCommentSections(kind, markdown);
-       │   // Guard against a lossy editor read wiping every comment: if the markdown carries NO recognizable comment
-       │   // sections while comments still exist (e.g. the editor returned empty/rendered text on close), treat it as
-       │   // "nothing to sync" instead of deleting them all. A real edit that removes one section still leaves the
-       │   // others, so per-comment deletion keeps working — only the all-or-nothing wipe is refused.
-       │   if (!parsed.sections.length) return { changed: false, hadComments: true, remaining: items.length };
-       │   var textBySeq = {};
-       │   parsed.sections.forEach(function (section) { textBySeq[section.comment.seq] = section.text; });
-       │   var removed = {};
-       │   var changed = false;
-       │   items.forEach(function (comment) {
-       │     var nextText = textBySeq[comment.seq];
-       │     if (typeof nextText !== 'string' || !nextText) { removed[comment.seq] = true; changed = true; return; }
-       │     if (comment.text !== nextText) { comment.text = nextText; changed = true; }
-       │   });
-       │   if (Object.keys(removed).length) {
-       │     reviewComments = reviewComments.filter(function (comment) { return !removed[comment.seq]; });
+   727 │ // The merged prompt's data shape: one block per kind that has open comments (its agent-contract prose,
+   728 │ // then its items), in order — questions first, so the agent answers those (no edits) before touching code
+   729 │ // for the change requests. A kind with no open comments is omitted entirely (heading, contract, and all).
+   730 │ // When NEITHER kind has anything open, one empty block is still returned so the panel isn't a dead surface
+   731 │ // (matching its long-standing behavior of a blank scratch document you can still type into and copy).
+   732 │ // Comment bodies are never edited by typing into this document (see mergedCardHtml/the merged dock) — they
+   733 │ // render `comment.text` verbatim and read/write straight through `reviewComments`, so there is no markdown
+   734 │ // round-trip of comment text to get wrong, and no reconcile step needed at all.
+   735 │ function mergedBlocks() {
+   736 │   var qItems = reviewComments.filter(function (c) { return c.kind === 'q' && !c.addressed; });
+   737 │   var cItems = reviewComments.filter(function (c) { return c.kind === 'c' && !c.addressed; });
+   738 │   var blocks = [];
+   739 │   if (qItems.length) blocks.push({ prose: mergePromptFor('q'), items: qItems });
+   740 │   if (cItems.length) {
+   741 │     // Change requests are task instructions, so they lead with the plan contract: plan first and decompose
+   742 │     // into verifiable steps without asking the agent to add an application-state file to the repository.
+   743 │     blocks.push({ prose: mergePromptFor('plan') + '\n\n' + mergePromptFor('c'), items: cItems });
    744 │   }
-       │   if (changed) { saveComments(); refreshComments(); }
-       │   return {
-       │     changed: changed,
-       │     hadComments: true,
-       │     remaining: reviewComments.filter(function (comment) { return comment.kind === kind && !comment.addressed; }).length,
-       │   };
-       │ }
-       │ 
-       │ function removeMergedCommentSection(kind, markdown, seq) {
-       │   var parsed = mergedCommentSections(kind, markdown);
-       │   var section = parsed.sections.find(function (candidate) { return candidate.comment.seq === seq; });
-       │   if (!section) return String(markdown || '');
-       │   parsed.lines.splice(section.startLine, section.endLine - section.startLine);
-       │   return parsed.lines.join('\n').replace(/\n{3,}$/g, '\n\n');
+   745 │   if (!blocks.length) blocks.push({ prose: '', items: [] });
+   746 │   return blocks;
    747 │ }
    748 │ 
-       │ function buildMergedText(kind) {
-       │   // "possibly addressed" comments are held back from the prompt so each round only carries the open items.
-       │   var items = reviewComments.filter(function (c) { return c.kind === kind && !c.addressed; });
+   749 │ // One unified hand-off document as a single string (Copy all's default, "Send to terminal", and tests).
+   750 │ // The live merged dock instead renders each block as its own small editable surface plus one non-editable
+   751 │ // card per comment (see openMergedView/currentMergedText in 08-dock.js) — this stays the static/default view.
+   752 │ function buildMergedText() {
    753 │   var nl = String.fromCharCode(10);
    754 │   var lines = [];
-       │   // Change requests are task instructions, so they lead with the plan contract: plan first and decompose
-       │   // into verifiable steps without asking the agent to add an application-state file to the repository.
-       │   // Questions are read-only clarifications, so they skip it.
-       │   if (kind === 'c') { lines.push(mergePromptFor('plan')); lines.push(''); }
-       │   // Per-kind agent contract heading (editable in Settings → Merge prompts; default otherwise).
-       │   lines.push(mergePromptFor(kind));
-       │   lines.push('');
-       │   lines.push(kind === 'q' ? t('merged.qHeading') : t('merged.cHeading'));
-       │   lines.push('');
-       │   items.forEach(function (c) {
-       │     lines.push('### ' + commentTargetLabel(c));
-       │     lines.push(c.text);
-       │     lines.push('');
+   755 │   mergedBlocks().forEach(function (block) {
+   756 │     if (!block.prose && !block.items.length) return; // the empty scratch-pad block prints nothing
+   757 │     if (block.prose) { lines.push(block.prose); lines.push(''); }
+   758 │     block.items.forEach(function (c) {
+   759 │       lines.push('### ' + commentTargetLabel(c));
+   760 │       lines.push(c.text);
+   761 │       lines.push('');
+   762 │     });
    763 │   });
    764 │   return lines.join(nl);
    765 │ }
+   766 │ 
+   767 │ // A comment's read-only card in the merged dock: same .mc-card/.mc-card-head/.mc-kind/.mc-target/.mc-card-body
+   768 │ // classes threadHtml() already renders in the diff/source view, so it looks and feels like the same "comment
+   769 │ // box" — just without the reopen/delete buttons (deletion happens by navigating to the source and using the
+   770 │ // existing select-row-then-Backspace flow there, not from this panel). `.mc-merged-card` carries the
+   771 │ // selection/keyboard behavior; `tabindex="-1"` makes it programmatically focusable without joining Tab order.
+   772 │ function mergedCardHtml(comment) {
+   773 │   return '<div class="mc-card mc-merged-card mc-' + comment.kind + '" data-comment-seq="' + comment.seq + '" tabindex="-1" role="button">'
+   774 │     + '<div class="mc-card-head"><span class="mc-kind">' + commentKindHtml(comment.kind) + '</span>'
+   775 │     + '<span class="mc-target">' + escapeHtml(commentTargetLabel(comment)) + '</span></div>'
+   776 │     + '<div class="mc-card-body">' + escapeHtml(comment.text) + '</div></div>';
+   777 │ }
```
