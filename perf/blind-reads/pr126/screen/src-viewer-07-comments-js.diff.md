# src/viewer/07-comments.js

1159 lines — +178 −149.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 109 unchanged lines folded ⋯
    110 │   });
    111 │   if (!changed) return; // nothing moved or re-flagged — skip the save/re-render
    112 │   saveComments();
    113 │   refreshComments();
    114 │ }
    115 │ function saveComments() {
+   116 │   persistSave(COMMENTS_KEY, reviewComments); // browser/static builds, and a non-git folder, have only this
+   117 │   saveThread();
+   118 │ }
+   119 │ 
+   120 │ // ===== The thread file: comments, agent answers and agent notes as one list (comments-file.ts) =====
+   121 │ // One record per comment. Everything at its default is omitted, and a reply inherits its parent's anchor, so
+   122 │ // the line an agent appends to answer a question is just {"id","re","by","text"} — both cheap to read into an
+   123 │ // agent's context and hard to get wrong when writing.
+   124 │ function commentToRecord(c) {
+   125 │   var record = { id: c.seq };
+   126 │   if (c.replyTo != null) record.re = c.replyTo;
+   127 │   if (c.by === 'agent') record.by = 'agent';
+   128 │   if (c.kind && c.kind !== 'q') record.kind = c.kind;
+   129 │   var parent = c.replyTo != null ? reviewComments.find(function (x) { return x.seq === c.replyTo; }) : null;
+   130 │   if (!parent || parent.path !== c.path) record.path = c.path;
+   131 │   if (!parent || parent.line !== c.line) record.line = c.line;
+   132 │   if (Number(c.from) && Number(c.from) !== c.line) record.from = Number(c.from);
+   133 │   if (Number(c.to) && Number(c.to) !== c.line) record.to = Number(c.to);
+   134 │   if (c.side) record.side = c.side;
+   135 │   if (c.anchorCode) record.anchor = c.anchorCode;
+   136 │   if (c.title) record.title = c.title;
+   137 │   if (c.addressed) record.addressed = true;
+   138 │   record.text = c.text;
+   139 │   return record;
+   140 │ }
+   141 │ function recordToComment(record, byId) {
+   142 │   var parent = record.re != null ? byId[record.re] : null;
+   143 │   var path = record.path != null ? String(record.path) : (parent ? parent.path : '');
+   144 │   var line = Math.max(1, Number(record.line) || (parent ? parent.line : 1));
+   145 │   var anchor = record.anchor != null ? String(record.anchor) : '';
+   146 │   return {
+   147 │     seq: Number(record.id), kind: String(record.kind || (parent ? parent.kind : (record.by === 'agent' ? 'note' : 'q'))),
+   148 │     by: record.by === 'agent' ? 'agent' : 'me', replyTo: record.re == null ? null : Number(record.re),
+   149 │     path: path, line: line, code: anchor, anchorCode: anchor,
+   150 │     from: Number(record.from) || line, to: Number(record.to) || line, side: record.side || null,
+   151 │     title: record.title ? String(record.title) : '',
+   152 │     addressed: !!record.addressed, anchorPresent: anchorLinePresent(path, anchor, anchor),
+   153 │     text: String(record.text == null ? '' : record.text),
+   154 │   };
+   155 │ }
+   156 │ function threadFromRecords(records) {
+   157 │   var byId = {}, out = [];
+   158 │   (Array.isArray(records) ? records : []).forEach(function (record) {
+   159 │     if (!record || !Number.isFinite(Number(record.id))) return;
+   160 │     var comment = recordToComment(record, byId);
+   161 │     byId[comment.seq] = comment;
+   162 │     out.push(comment);
+   163 │   });
+   164 │   return out;
+   165 │ }
+   166 │ // Debounced because one rebuild can remap many comments at once. Main keeps anything an agent appended since
+   167 │ // this renderer last read the file (knownMaxId), so saving a comment never swallows an answer that landed a
+   168 │ // moment earlier.
+   169 │ var threadSaveTimer = 0;
+   170 │ function saveThread() {
+   171 │   if (!(window.kakapoComments && typeof window.kakapoComments.write === 'function')) return;
+   172 │   if (threadSaveTimer) clearTimeout(threadSaveTimer);
+   173 │   threadSaveTimer = setTimeout(function () {
+   174 │     threadSaveTimer = 0;
+   175 │     try {
+   176 │       window.kakapoComments.write({ records: reviewComments.map(commentToRecord), knownMaxId: commentSeq })
+   177 │         .then(function (result) { if (result && result.arrived && result.arrived.length) applyThreadRecords(null, result.arrived); }, function () {});
+   178 │     } catch (e) {}
+   179 │   }, 250);
+   180 │ }
+   181 │ // The file is the source of truth: whatever it says replaces what is in memory (a full swap cannot drift the
+   182 │ // way a delta can). `extra` appends records main kept from a concurrent agent write.
+   183 │ function applyThreadRecords(records, extra) {
+   184 │   var next = records ? threadFromRecords(records) : reviewComments.slice();
+   185 │   if (extra && extra.length) {
+   186 │     var byId = {};
+   187 │     next.forEach(function (c) { byId[c.seq] = c; });
+   188 │     threadFromRecords(extra).forEach(function (c) { if (!byId[c.seq]) next.push(c); });
+   189 │   }
+   190 │   reviewComments = next;
+   191 │   commentSeq = reviewComments.reduce(function (max, c) { return Math.max(max, c.seq || 0); }, 0);
    192 │   persistSave(COMMENTS_KEY, reviewComments);
-       │   syncAnswersChecklist();
-       │ }
-       │ // answers.json is the agent's copy of this conversation, so it tracks the comments instead of being written
-       │ // once per hand-off: a follow-up typed after the prompt was sent used to exist only inside the app, and an
-       │ // agent re-reading the file found the round it was handed and nothing past it — the reply was unanswerable.
-       │ // Main merges by seq (answers-ipc.ts), so answers already written survive every one of these writes.
-       │ // Debounced because a rebuild can remap many comments at once.
-       │ var answersSyncTimer = 0;
-       │ function syncAnswersChecklist() {
-       │   if (!(window.kakapoAnswers && typeof window.kakapoAnswers.write === 'function')) return;
-       │   if (answersSyncTimer) clearTimeout(answersSyncTimer);
-       │   answersSyncTimer = setTimeout(function () {
-       │     answersSyncTimer = 0;
-       │     var items = answersChecklistItems();
-       │     if (items.length) { try { window.kakapoAnswers.write(items); } catch (e) {} }
-       │   }, 300);
+   193 │   // Agent-driven, so the re-render yields to a terminal being typed into (see refreshCommentsWhenNotTyping).
+   194 │   if (typeof refreshCommentsWhenNotTyping === 'function') refreshCommentsWhenNotTyping(); else refreshComments();
+   195 │   if (typeof syncRail === 'function') { try { syncRail(); } catch (e) {} } // the Explain rail lights up on notes
+   196 │ }
+   197 │ // Startup. The file wins when it exists; when it does not, this workspace's existing comments (app settings)
+   198 │ // and Explain notes (annotations.json) are folded into it once, so unifying the stores loses nothing.
+   199 │ function loadThread() {
+   200 │   if (!(window.kakapoComments && typeof window.kakapoComments.read === 'function')) return;
+   201 │   window.kakapoComments.read().then(function (result) {
+   202 │     if (!result) return;
+   203 │     annotationsPath = result.path || '';
+   204 │     if (result.exists) { applyThreadRecords(result.records); return; }
+   205 │     var migrated = reviewComments.slice();
+   206 │     var nextSeq = migrated.reduce(function (max, c) { return Math.max(max, c.seq || 0); }, 0);
+   207 │     // A pre-unification answer was a field ON the question; it becomes what it always was — a reply.
+   208 │     migrated.slice().forEach(function (c) {
+   209 │       if (!c.answer) return;
+   210 │       migrated.push({ seq: ++nextSeq, kind: c.kind, by: 'agent', replyTo: c.seq, path: c.path, line: c.line,
+   211 │         code: '', anchorCode: '', from: c.line, to: c.line, side: null, title: '', addressed: false,
+   212 │         anchorPresent: false, text: String(c.answer) });
+   213 │       delete c.answer; delete c.answeredAt;
+   214 │     });
+   215 │     (result.legacyNotes || []).forEach(function (note) {
+   216 │       if (!note || !note.path || !note.text) return;
+   217 │       migrated.push({ seq: ++nextSeq, kind: 'note', by: 'agent', replyTo: null, path: String(note.path),
+   218 │         line: Math.max(1, Number(note.line) || 1), code: '', anchorCode: '', from: Number(note.line) || 1,
+   219 │         to: Number(note.line) || 1, side: null, title: note.title ? String(note.title) : '', addressed: false,
+   220 │         anchorPresent: false, text: String(note.text) });
+   221 │     });
+   222 │     reviewComments = migrated;
+   223 │     commentSeq = nextSeq;
+   224 │     saveThread();
+   225 │     refreshComments();
+   226 │   }, function () {});
+   227 │ }
+   228 │ if (window.kakapoComments && typeof window.kakapoComments.onUpdate === 'function') {
+   229 │   window.kakapoComments.onUpdate(function (payload) {
+   230 │     try { applyThreadRecords(payload && payload.records); } catch (e) {}
+   231 │   });
    232 │ }
+   233 │ loadThread();
    234 │ function hasProjectExistenceBridge() {
    235 │   return !!(window.kakapoFile && typeof window.kakapoFile.existingPaths === 'function');
    236 │ }
    237 │ function commentFileIsKnownMissing(path) {
    238 │   var file = sourceByPath.get(path);
    239 │   if (file) {
        ⋯ 54 unchanged lines folded ⋯
    294 │   return commentKindIcon(kind) + '<span class="mc-kind-text">' + escapeHtml(commentKindLabel(kind)) + '</span>';
    295 │ }
    296 │ function relevantLines(path) {
    297 │   var set = {};
    298 │   reviewComments.forEach(function (c) { if (c.path === path) set[c.line] = true; });
    299 │   if (composerState && composerState.path === path) set[composerState.line] = true;
-       │   annotationLines(path, set); // agent-written notes share the same thread rows (23-annotations.js)
    300 │   return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
    301 │ }
    302 │ function addComment(kind, path, line, code, text, from, to, side, anchorCode, replyTo) {
    303 │   var trimmed = String(text || '').trim();
    304 │   if (!trimmed) return;
    305 │   commentSeq += 1;
    306 │   var hasFrom = from != null && from !== '' && Number.isFinite(Number(from));
    307 │   var hasTo = to != null && to !== '' && Number.isFinite(Number(to));
    308 │   var start = hasFrom ? Number(from) : Number(line);
    309 │   var end = hasTo ? Number(to) : Number(line);
    310 │   if (start > end) { var swap = start; start = end; end = swap; }
    311 │   reviewComments.push({
-       │     seq: commentSeq, kind: kind, path: path, line: line, code: String(code || ''), text: trimmed,
+   312 │     seq: commentSeq, kind: kind, by: 'me', path: path, line: line, code: String(code || ''), text: trimmed,
    313 │     from: start, to: end, side: side || null, anchorCode: String(anchorCode == null ? code || '' : anchorCode),
+   314 │     title: '',
    315 │     // Record whether the anchor line exists now so a later rebuild can tell "the line I commented on changed"
    316 │     // from "this old-side anchor was never in the working tree". addressed starts false.
    317 │     anchorPresent: anchorLinePresent(path, anchorCode, code), addressed: false,
-       │     // Filled in by applyAnswersUpdate() once an agent writes into answers.json (see 08-dock.js/answers-ipc.ts).
-       │     answer: null, answeredAt: null,
-       │     // Set when this comment continues an existing exchange (the Reply button on an answered card). The
-       │     // follow-up is a full comment of its own — own seq, own answer — that carries its ancestors' Q&A to the
-       │     // agent as context, so "why did you do it that way?" isn't handed over with the question stripped off.
+   318 │     // Set when this comment continues an existing exchange (a Reply on any card in it). The follow-up is a
+   319 │     // full comment of its own — own seq, own replies — anchored where its parent is, so it renders and
+   320 │     // travels as part of the same thread.
    321 │     replyTo: replyTo == null ? null : Number(replyTo),
    322 │   });
    323 │   saveComments();
    324 │ }
-       │ // The whole exchange a comment continues, oldest turn first: any agent note on its line, then each ancestor
-       │ // comment with the answer it got. Both ends of the hand-off use it (the quoted lines in mergedItemLines and
-       │ // the `thread` field of the answers checklist in 08-dock.js), so the agent writes the next reply knowing
-       │ // every earlier turn. A note has no question of its own, so its turn carries a null prompt — without it a
-       │ // reply opened from an explain card reached the agent as a bare "why that way?" with no "that way".
+   325 │ // Every earlier turn of the exchange a comment continues, oldest first — whoever wrote each one. The
+   326 │ // hand-off document quotes these above the follow-up itself (mergedItemLines), so a bare "why that way?"
+   327 │ // never reaches an agent with the "that way" stripped off.
    328 │ function commentThreadContext(comment) {
-       │   var turns = [];
-       │   if (typeof annotationsAt === 'function') {
-       │     annotationsAt(comment.path, comment.line).forEach(function (note) { turns.push({ prompt: null, answer: note.text }); });
-       │   }
-       │   commentAncestry(comment).forEach(function (parent) { turns.push({ prompt: parent.text, answer: parent.answer || null }); });
-       │   return turns;
+   329 │   return commentAncestry(comment).map(function (parent) {
+   330 │     return { by: parent.by === 'agent' ? 'agent' : 'me', kind: parent.kind, text: parent.text };
+   331 │   });
+   332 │ }
+   333 │ // Has the agent replied to this comment (directly, or further down its chain)? What "answered" means now
+   334 │ // that an answer is a reply rather than a field on the question.
+   335 │ function hasAgentReply(comment) {
+   336 │   return reviewComments.some(function (c) { return c.by === 'agent' && c.replyTo === comment.seq; });
    337 │ }
    338 │ // Walk a comment's reply chain back to its root, oldest exchange first. Used to give an agent the
    339 │ // conversation a follow-up belongs to (see the answers payload in 08-dock.js) and to indent the thread.
    340 │ function commentAncestry(comment) {
    341 │   var chain = [], guard = 0, node = comment;
    342 │   while (node && node.replyTo != null && ++guard < 50) {
        ⋯ 123 unchanged lines folded ⋯
    466 │   var line = Math.max(1, Number(s && s.line) || 1);
    467 │   var from = Math.max(1, Number(s && s.from) || line);
    468 │   var to = Math.max(1, Number(s && s.to) || line);
    469 │   if (from > to) { var swap = from; from = to; to = swap; }
    470 │   return '@' + String(s && s.path || '') + '#L' + from + (to !== from ? '-' + to : '');
    471 │ }
-       │ // An agent writes markdown — bold, lists, fenced code, mermaid — so render it, the same way agent
-       │ // annotations already do. Escaping it left "**워밍스타트 씨앗**" and "1." literally on screen. Falls back to
-       │ // escaped text if the markdown runtime is unavailable (browser/static builds without it).
-       │ function agentBodyHtml(text) {
-       │   if (typeof annotationBodyHtml === 'function') {
-       │     try { return annotationBodyHtml(text); } catch (e) { /* fall through to plain text */ }
-       │   }
-       │   return '<div class="mc-answer-plain">' + escapeHtml(text) + '</div>';
-       │ }
-       │ // Rendered inside a comment's .mc-card, right after .mc-card-body, once an agent has written an answer
-       │ // into answers.json (see applyAnswersUpdate below). Empty string — nothing rendered — until then.
-       │ function commentAnswerHtml(c) {
-       │   if (!c || !c.answer) return '';
-       │   // The answer is where the exchange usually continues — "so why not X?", "then do Y instead". Put Reply on
-       │   // the answer itself so the follow-up is one click from what it answers, rather than making the reviewer
-       │   // scroll back up to the question's own header to find the same button.
-       │   return '<div class="mc-card-answer"><span class="mc-answer-label">' + escapeHtml(t('comment.answer')) + '</span>'
-       │     + '<button type="button" class="mc-reply mc-answer-reply" data-seq="' + c.seq + '"'
-       │     + ' aria-label="' + escapeHtml(t('comment.reply')) + '" title="' + escapeHtml(t('comment.reply')) + '">↩</button>'
-       │     + '<div class="mc-answer-body markdown-body mc-ai-body">' + agentBodyHtml(c.answer) + '</div></div>';
-       │ }
    472 │ // Once a thread is a conversation — the agent answered, the agent left a note, or someone already followed up
    473 │ // — the next turn is expected, so the box for it stands open at the end of the thread instead of hiding behind
    474 │ // the ↩ button. A lone unanswered comment gets nothing: there is no exchange to continue yet, and one waiting
    475 │ // box per comment would litter the diff. Clicking it opens the real composer (one shared composerState), on
-       │ // the last comment in the thread so the conversation keeps going in a line rather than branching.
+   476 │ // the last card in the thread so the conversation keeps going in a line rather than branching.
    477 │ function replyStubHtml(path, line) {
    478 │   if (composerState && composerState.path === path && composerState.line === line) return ''; // already open here
    479 │   var cards = commentsAt(path, line);
-       │   var notes = typeof annotationsAt === 'function' ? annotationsAt(path, line) : [];
-       │   var exchange = notes.length || cards.some(function (c) { return c.answer || c.replyTo != null; });
+   480 │   var exchange = cards.some(function (c) { return c.by === 'agent' || c.replyTo != null; });
    481 │   if (!exchange) return '';
-       │   var last = cards.length ? cards[cards.length - 1] : null;
+   482 │   var last = cards[cards.length - 1];
    483 │   return '<button type="button" class="mc-card mc-reply-stub" data-path="' + escapeHtml(path) + '" data-line="' + line + '"'
-       │     + (last ? ' data-seq="' + last.seq + '"' : '') + '>' + escapeHtml(t('composer.reply')) + '</button>';
+   484 │     + ' data-seq="' + last.seq + '">' + escapeHtml(t('composer.reply')) + '</button>';
+   485 │ }
+   486 │ // One card per turn, in the order they were written — the reviewer's own (below) and the agent's
+   487 │ // (agentCardHtml, 23-annotations.js), which is the only difference between them now.
+   488 │ function reviewerCardHtml(c) {
+   489 │   var target = commentTargetLabel(c);
+   490 │   var addressed = !!c.addressed;
+   491 │   return '<div class="mc-card mc-' + c.kind + (addressed ? ' mc-addressed' : '') + (c.replyTo != null ? ' mc-reply-card' : '') + '">'
+   492 │     + '<div class="mc-card-head"><span class="mc-kind">' + commentKindHtml(c.kind) + '</span>'
+   493 │     + '<span class="mc-target" title="' + escapeHtml(target) + '">' + escapeHtml(target) + '</span>'
+   494 │     + (addressed ? '<span class="mc-addressed-tag" title="' + escapeHtml(t('comment.addressed.hint')) + '">' + escapeHtml(t('comment.addressed')) + '</span>' : '')
+   495 │     + (addressed ? '<button type="button" class="mc-reopen" data-seq="' + c.seq + '" aria-label="' + escapeHtml(t('comment.reopen')) + '" title="' + escapeHtml(t('comment.reopen')) + '">↺</button>' : '')
+   496 │     + '<button type="button" class="mc-reply" data-seq="' + c.seq + '" aria-label="' + escapeHtml(t('comment.reply')) + '" title="' + escapeHtml(t('comment.reply')) + '">↩</button>'
+   497 │     + '<button type="button" class="mc-del" data-keyhint="Del" data-seq="' + c.seq + '" aria-label="' + escapeHtml(t('composer.delete')) + '" title="' + escapeHtml(t('composer.delete')) + '">×</button></div>'
+   498 │     + '<div class="mc-card-body">' + escapeHtml(c.text) + '</div></div>';
    499 │ }
    500 │ function threadHtml(path, line) {
-       │   // Agent notes first: they explain the code the reviewer is about to comment on.
-       │   var html = annotationsThreadHtml(path, line);
+   501 │   var html = '';
    502 │   commentsAt(path, line).forEach(function (c) {
    503 │     if (composerState && composerState.editSeq === c.seq) return; // being edited -> rendered as the composer below
-       │     var target = commentTargetLabel(c);
-       │     var addressed = !!c.addressed;
-       │     html += '<div class="mc-card mc-' + c.kind + (addressed ? ' mc-addressed' : '') + (c.replyTo != null ? ' mc-reply-card' : '') + '">'
-       │       + '<div class="mc-card-head"><span class="mc-kind">' + commentKindHtml(c.kind) + '</span>'
-       │       + '<span class="mc-target" title="' + escapeHtml(target) + '">' + escapeHtml(target) + '</span>'
-       │       + (addressed ? '<span class="mc-addressed-tag" title="' + escapeHtml(t('comment.addressed.hint')) + '">' + escapeHtml(t('comment.addressed')) + '</span>' : '')
-       │       + (addressed ? '<button type="button" class="mc-reopen" data-seq="' + c.seq + '" aria-label="' + escapeHtml(t('comment.reopen')) + '" title="' + escapeHtml(t('comment.reopen')) + '">↺</button>' : '')
-       │       + '<button type="button" class="mc-reply" data-seq="' + c.seq + '" aria-label="' + escapeHtml(t('comment.reply')) + '" title="' + escapeHtml(t('comment.reply')) + '">↩</button>'
-       │       + '<button type="button" class="mc-del" data-keyhint="Del" data-seq="' + c.seq + '" aria-label="' + escapeHtml(t('composer.delete')) + '" title="' + escapeHtml(t('composer.delete')) + '">×</button></div>'
-       │       + '<div class="mc-card-body">' + escapeHtml(c.text) + '</div>' + commentAnswerHtml(c) + '</div>';
+   504 │     html += c.by === 'agent' ? agentCardHtml(c) : reviewerCardHtml(c);
    505 │   });
    506 │   html += replyStubHtml(path, line);
    507 │   if (composerState && composerState.path === path && composerState.line === line) {
    508 │     var ph = composerState.replyTo != null ? t('composer.reply')
    509 │       : composerState.kind === 'q' ? t('composer.question') : t('composer.changeRequest');
    510 │     html += '<div class="mc-card mc-' + composerState.kind + ' mc-composer' + (composerState.replyTo != null ? ' mc-reply-card' : '') + '">'
        ⋯ 82 unchanged lines folded ⋯
    593 │     var path = (nameEl && nameEl.textContent ? nameEl.textContent : '').trim();
    594 │     if (!path) return;
    595 │     var pathComments = commentsByPath[path] || [];
    596 │     var activeComposer = composerState && composerState.path === path ? composerState : null;
    597 │     var renderKey = JSON.stringify({
    598 │       comments: pathComments.map(function (comment) {
-       │         return [comment.seq, comment.kind, comment.line, comment.from, comment.to, comment.text, comment.answer, comment.answeredAt];
+   599 │         return [comment.seq, comment.kind, comment.by, comment.replyTo, comment.line, comment.from, comment.to, comment.text];
    600 │       }),
    601 │       composer: activeComposer
    602 │         ? [activeComposer.kind, activeComposer.line, activeComposer.from, activeComposer.to, activeComposer.editSeq, activeComposer.editText || '']
    603 │         : null,
-       │       annotations: annotationRenderKey(path),
    604 │     });
    605 │     var lines = relevantLines(path);
    606 │     var existingRows = w.querySelectorAll('.mc-comment-row');
    607 │     var existingSpacers = w.querySelectorAll('.mc-comment-spacer-row');
    608 │     // A watch/lazy body swap can remove rows without changing comment data. Count expected timeline slots as
    609 │     // part of the cache validity check so that a newly materialized table still receives its comments.
        ⋯ 164 unchanged lines folded ⋯
    774 │ // and writing what reads as an unrelated new comment. The reply inherits the parent's anchor, so it lives in
    775 │ // the same thread and travels with it; kind is inherited too (a follow-up to a question is still a question).
    776 │ function openReplyComposer(seq) {
    777 │   var parent = reviewComments.find(function (x) { return x.seq === seq; });
    778 │   if (!parent) return;
    779 │   composerState = {
-       │     kind: parent.kind, path: parent.path, line: parent.line, code: parent.code, anchorCode: parent.anchorCode,
+   780 │     // A follow-up to an explanation is a question — inheriting `note` would make the reviewer's own words
+   781 │     // read as the agent's and keep them out of the hand-off entirely. Every other kind carries over, so a
+   782 │     // follow-up inside a change-request thread stays a change request.
+   783 │     kind: parent.kind === 'note' ? 'q' : parent.kind,
+   784 │     path: parent.path, line: parent.line, code: parent.code, anchorCode: parent.anchorCode,
    785 │     from: parent.from, to: parent.to, side: parent.side, replyTo: parent.seq,
    786 │   };
    787 │   try { var rsel = window.getSelection(); if (rsel) rsel.removeAllRanges(); } catch (e) {}
    788 │   refreshComments();
    789 │ }
-       │ // Replying to an agent note. There is no parent comment to inherit an anchor from — the note is not a
-       │ // comment — so the composer anchors to the note's own line, which is what puts the reply directly under it
-       │ // in the same thread (threadHtml renders notes first, then the comments for that line). A question is the
-       │ // register a follow-up to an explanation is almost always in.
-       │ function openAnnotationReplyComposer(path, line) {
-       │   if (!path || !(line > 0)) return;
-       │   composerState = { kind: 'q', path: path, line: line };
-       │   try { var asel = window.getSelection(); if (asel) asel.removeAllRanges(); } catch (e) {}
-       │   refreshComments();
-       │ }
    790 │ function closeComposer() {
    791 │   if (!composerState) return;
    792 │   composerState = null;
    793 │   refreshComments();
    794 │   flushPendingDiffUpdate(); // apply any live watch refresh that was held while composing
    795 │ }
        ⋯ 224 unchanged lines folded ⋯
   1020 │   return navigateToLineInDiff(c.path, Number(c.from) || c.line, c.side);
   1021 │ }
   1022 │ // The Cmd+F7 entry point (05-keymap.js). delta: +1 next, -1 previous, wrapping at both ends — a short
   1023 │ // browsing aid, not F7's "press again to cross a file" boundary gate (that exists to protect against
   1024 │ // skipping an unviewed file, which doesn't apply to a deliberately-browsed comment list).
   1025 │ // Pick the next (delta > 0) or previous anchor relative to wherever the caret currently is, wrapping at
-       │ // both ends. `list` is already in diff order (sortedNavComments / sortedAnnotations); each item needs a
+  1026 │ // both ends. `list` is already in diff order (sortedNavComments); each item needs a
   1027 │ // .path and a line (.from or .line). Used by F8, which walks review comments and agent notes as one list.
   1028 │ // so the two step through the review identically. Assumes a non-empty list — callers hint and bail first.
   1029 │ function stepAnchor(delta, list) {
   1030 │   var order = navOrderFor(list);
   1031 │   var curPath = null, curLine = -1;
   1032 │   if (isDiffViewVisible() && diffCursor) {
   1033 │     var curWrapper = diffWrapperByPath(diffCursor.path);
   1034 │     var curRow = curWrapper ? diffRowAt(curWrapper, diffCursor.side, diffCursor.rowIndex) : null;
   1035 │     curPath = diffCursor.path; curLine = curRow ? diffLineNumber(curRow) : -1;
   1036 │   } else if (isSourceViewerVisible() && viewerCursor) {
   1037 │     curPath = viewerCursor.path; curLine = viewerCursor.lineIndex + 1;
   1038 │   }
   1039 │   var curOrder = curPath != null && curPath in order ? order[curPath] : null;
   1040 │   function rank(c) { return c.path in order ? order[c.path] : Infinity; }
   1041 │   function lineOf(c) { return Number(c.from) || c.line || 0; }
   1042 │   if (delta > 0) {
   1043 │     return list.find(function (c) {
   1044 │       if (curOrder == null) return true;
   1045 │       return rank(c) > curOrder || (rank(c) === curOrder && lineOf(c) > curLine);
   1046 │     }) || list[0];
   1047 │   }
   1048 │   for (var i = list.length - 1; i >= 0; i--) {
   1049 │     var c = list[i];
   1050 │     if (curOrder == null || rank(c) < curOrder || (rank(c) === curOrder && lineOf(c) < curLine)) return c;
   1051 │   }
   1052 │   return list[list.length - 1];
   1053 │ }
-       │ // F8 steps every note on the diff, whoever wrote it: an agent's explanation and a reviewer's question are
-       │ // the same object to a reader walking the file, and having them on two different keys meant stepping through
-       │ // one while silently skipping the other. Sorted together by anchor, so the walk follows the file.
+  1054 │ // F8 steps every card on the diff, whoever wrote it — an agent's explanation and a reviewer's question are
+  1055 │ // the same object to a reader walking the file. They are one list now, so this is just that list in file
+  1056 │ // order; the name stays because the whole viewer calls it.
   1057 │ function sortedNavThread() {
-       │   var notes = typeof sortedAnnotations === 'function' ? sortedAnnotations() : [];
-       │   var all = sortedNavComments().concat(notes);
-       │   var order = navOrderFor(all);
-       │   return all.sort(function (a, b) {
-       │     var oa = a.path in order ? order[a.path] : Infinity;
-       │     var ob = b.path in order ? order[b.path] : Infinity;
-       │     if (oa !== ob) return oa - ob;
-       │     var la = Number(a.from) || a.line || 0, lb = Number(b.from) || b.line || 0;
-       │     if (la !== lb) return la - lb;
-       │     // A note explains the code the comment is about, so it comes first on a shared line — the same order
-       │     // threadHtml renders them in.
-       │     var sa = a.seq == null ? -1 : a.seq, sb = b.seq == null ? -1 : b.seq;
-       │     return sa - sb;
-       │   });
+  1058 │   return sortedNavComments();
   1059 │ }
   1060 │ // The card hangs BELOW the line it is anchored to, so revealing only the anchor row leaves the card — the
   1061 │ // thing the reader is actually going to — hanging off the bottom edge, clipped. Center the whole thread row
   1062 │ // instead. Scheduled after the caret's own reveal (registered first, so this frame's later scroll wins), and
   1063 │ // retried a few frames because a freshly opened source file renders its rows asynchronously.
   1064 │ function centerThreadRow(path, line, tries) {
   1065 │   requestAnimationFrame(function () {
   1066 │     var row = null;
   1067 │     if (typeof isSourceViewerVisible === 'function' && isSourceViewerVisible()) {
   1068 │       var anchor = document.querySelector('#source-body .source-row[data-line-index="' + (line - 1) + '"]');
   1069 │       var next = anchor ? anchor.nextElementSibling : null;
   1070 │       row = next && next.classList.contains('mc-comment-row') ? next : anchor;
   1071 │     } else {
   1072 │       var wrapper = typeof diffWrapperByPath === 'function' ? diffWrapperByPath(path) : null;
   1073 │       row = wrapper ? wrapper.querySelector('.mc-comment-row[data-comment-slot="' + line + '"]') : null;
   1074 │     }
   1075 │     if (row && row.scrollIntoView) { try { row.scrollIntoView({ block: 'center' }); } catch (e) {} return; }
   1076 │     if ((tries || 0) < 3) centerThreadRow(path, line, (tries || 0) + 1);
   1077 │   });
   1078 │ }
   1079 │ function gotoComment(delta) {
   1080 │   var list = sortedNavThread();
   1081 │   if (!list.length) { showCaretHint(t('comment.nav.none')); return true; }
   1082 │   var target = stepAnchor(delta, list);
-       │   // A comment knows its own seq and can be navigated to precisely; a note is anchored by line.
-       │   if (target.seq != null) {
-       │     if (!isDiffViewVisible() || !navigateToCommentInDiff(target.seq)) navigateToComment(target.seq);
-       │   } else if (!isDiffViewVisible() || !navigateToLineInDiff(target.path, target.line, 'new')) {
-       │     navigateToLine(target.path, target.line);
-       │   }
+  1083 │   if (!isDiffViewVisible() || !navigateToCommentInDiff(target.seq)) navigateToComment(target.seq);
   1084 │   centerThreadRow(target.path, Number(target.line) || 1, 0);
   1085 │   return true;
   1086 │ }
   1087 │ 
   1088 │ // The merged prompt's data shape: one block per kind that has open comments (its agent-contract prose,
   1089 │ // then its items), in order — questions first, so the agent answers those (no edits) before touching code
   1090 │ // for the change requests. A kind with no open comments is omitted entirely (heading, contract, and all).
   1091 │ // When NEITHER kind has anything open, one empty block is still returned so the panel isn't a dead surface
   1092 │ // (matching its long-standing behavior of a blank scratch document you can still type into and copy).
   1093 │ // Comment bodies are never edited by typing into this document (see mergedCardHtml/the merged dock) — they
   1094 │ // render `comment.text` verbatim and read/write straight through `reviewComments`, so there is no markdown
   1095 │ // round-trip of comment text to get wrong, and no reconcile step needed at all.
   1096 │ function mergedBlocks() {
-       │   var qItems = reviewComments.filter(function (c) { return c.kind === 'q' && !c.addressed; });
-       │   var cItems = reviewComments.filter(function (c) { return c.kind === 'c' && !c.addressed; });
+  1097 │   // An agent's own cards (its answers and its notes) are not requests going back to it, so they are never
+  1098 │   // items here — they reach it as the quoted context of the follow-up that continues them.
+  1099 │   var open = reviewComments.filter(function (c) { return c.by !== 'agent' && !c.addressed; });
+  1100 │   var qItems = open.filter(function (c) { return c.kind === 'q'; });
+  1101 │   var cItems = open.filter(function (c) { return c.kind === 'c'; });
   1102 │   var blocks = [];
   1103 │   if (qItems.length) blocks.push({ prose: mergePromptFor('q'), items: qItems });
   1104 │   if (cItems.length) {
   1105 │     // Change requests are task instructions, so they lead with the plan contract: plan first and decompose
   1106 │     // into verifiable steps without asking the agent to add an application-state file to the repository.
   1107 │     blocks.push({ prose: mergePromptFor('plan') + '\n\n' + mergePromptFor('c'), items: cItems });
   1108 │   }
   1109 │   if (!blocks.length) blocks.push({ prose: '', items: [] });
   1110 │   return blocks;
   1111 │ }
   1112 │ 
   1113 │ // One unified hand-off document as a single string (Copy all's default, "Send to terminal", and tests).
   1114 │ // The live merged dock instead renders each block as its own small editable surface plus one non-editable
   1115 │ // card per comment (see openMergedView/currentMergedText in 08-dock.js) — this stays the static/default view.
   1116 │ // One comment's lines in the hand-off document — shared with the live panel's currentMergedText (08-dock.js)
-       │ // so the two can't drift. A follow-up leads with the exchange it continues, quoted, because the checklist is
-       │ // rewritten every round: without it the agent reads "why did you do it that way?" and has no "that way".
+  1117 │ // so the two can't drift. The id leads the heading because that is what an agent replies to: it appends a
+  1118 │ // line with `"re": <id>` to the thread file. A follow-up quotes the exchange it continues, so the request
+  1119 │ // reads on its own even before the agent opens that file.
   1120 │ function mergedItemLines(c) {
-       │   var lines = ['### ' + commentTargetLabel(c)];
+  1121 │   var lines = ['### #' + c.seq + ' ' + commentTargetLabel(c)];
   1122 │   commentThreadContext(c).forEach(function (turn) {
-       │     if (turn.prompt) lines.push('> ' + turn.prompt.split('\n').join('\n> '));
-       │     if (turn.answer) {
-       │       if (turn.prompt) lines.push('>', '> ' + t('comment.answer') + ': ' + turn.answer.split('\n').join('\n> '));
-       │       else lines.push('> ' + turn.answer.split('\n').join('\n> ')); // an agent note: its own statement, no question above it
-       │     }
+  1123 │     // Whose words these are matters to the agent reading them back: its own explanation, its own answer, or
+  1124 │     // the reviewer's earlier question (unlabelled — the document is addressed to the agent).
+  1125 │     var label = turn.by !== 'agent' ? '' : (turn.kind === 'note' ? t('annotate.kind') : t('comment.answer')) + ': ';
+  1126 │     lines.push('> ' + (label + turn.text).split('\n').join('\n> '));
   1127 │     lines.push('');
   1128 │   });
   1129 │   lines.push(c.text);
   1130 │   lines.push('');
   1131 │   return lines;
   1132 │ }
-       │ // The checklist the agent fills in: one item per open comment, in the same order the hand-off document lists
-       │ // them, each carrying the exchange it continues. Written on every comment change (syncAnswersChecklist) and
-       │ // again when the prompt is sent (08-dock.js), so the two can never describe different conversations.
-       │ function answersChecklistItems() {
-       │   return mergedBlocks().reduce(function (all, block) { return all.concat(block.items); }, []).map(function (c) {
-       │     var item = { seq: c.seq, kind: c.kind, target: commentTargetLabel(c), prompt: c.text, answer: null, answeredAt: null };
-       │     var thread = commentThreadContext(c);
-       │     if (thread.length) item.thread = thread;
-       │     return item;
-       │   });
-       │ }
   1133 │ function buildMergedText() {
   1134 │   var nl = String.fromCharCode(10);
   1135 │   var lines = [];
   1136 │   mergedBlocks().forEach(function (block) {
   1137 │     if (!block.prose && !block.items.length) return; // the empty scratch-pad block prints nothing
   1138 │     if (block.prose) { lines.push(block.prose); lines.push(''); }
   1139 │     block.items.forEach(function (c) { lines.push.apply(lines, mergedItemLines(c)); });
   1140 │   });
   1141 │   return lines.join(nl);
   1142 │ }
   1143 │ 
   1144 │ // A comment's read-only card in the merged dock: same .mc-card/.mc-card-head/.mc-kind/.mc-target/.mc-card-body
   1145 │ // classes threadHtml() already renders in the diff/source view, so it looks and feels like the same "comment
   1146 │ // box" — just without the reopen/delete buttons (deletion happens by navigating to the source and using the
   1147 │ // existing select-row-then-Backspace flow there, not from this panel). `.mc-merged-card` carries the
   1148 │ // selection/keyboard behavior; `tabindex="-1"` makes it programmatically focusable without joining Tab order.
   1149 │ // An answered comment shows only a tag here, never the answer body: this panel is the hand-off document you
   1150 │ // scan and send, and a multi-paragraph agent answer inlined into it buries the requests you're actually
   1151 │ // reviewing. The full answer stays one click away, in the thread at the comment's own line.
   1152 │ function mergedCardHtml(comment) {
   1153 │   return '<div class="mc-card mc-merged-card mc-' + comment.kind + '" data-comment-seq="' + comment.seq + '" tabindex="-1" role="button">'
   1154 │     + '<div class="mc-card-head"><span class="mc-kind">' + commentKindHtml(comment.kind) + '</span>'
   1155 │     + '<span class="mc-target">' + escapeHtml(commentTargetLabel(comment)) + '</span>'
-       │     + (comment.answer ? '<span class="mc-answered-tag" title="' + escapeHtml(t('comment.answered.hint')) + '">' + escapeHtml(t('comment.answered')) + '</span>' : '')
+  1156 │     + (hasAgentReply(comment) ? '<span class="mc-answered-tag" title="' + escapeHtml(t('comment.answered.hint')) + '">' + escapeHtml(t('comment.answered')) + '</span>' : '')
   1157 │     + '</div>'
   1158 │     + '<div class="mc-card-body">' + escapeHtml(comment.text) + '</div></div>';
   1159 │ }
-       │ 
-       │ // Pushed from main (kakapo:answers-update, see answers-ipc.ts's syncAnswersFile) whenever the agent writes
-       │ // new answers into answers.json. Matches each item back to reviewComments by seq — the only id stable
-       │ // across a comment's text being edited later; an item whose seq no longer exists (comment deleted in the
-       │ // meantime) is dropped silently rather than resurrecting it.
-       │ function applyAnswersUpdate(items) {
-       │   if (!Array.isArray(items) || !items.length) return;
-       │   var changed = false;
-       │   items.forEach(function (item) {
-       │     var c = reviewComments.find(function (x) { return x.seq === item.seq; });
-       │     if (!c) return;
-       │     c.answer = item.answer;
-       │     c.answeredAt = item.answeredAt;
-       │     changed = true;
-       │   });
-       │   // Agent-driven, so the re-render yields to a terminal being typed into (see refreshCommentsWhenNotTyping).
-       │   if (changed) { saveComments(); refreshCommentsWhenNotTyping(); }
-       │ }
```
