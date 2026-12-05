# src/viewer/05-keymap.js

A file this change creates — +470 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
+     1 │ function isFloatingModalOpen() {
+     2 │   var sm = document.getElementById('settings-modal');
+     3 │   if (sm && !sm.classList.contains('hidden')) return true;
+     4 │   // The merged/memo panels are now docked (inline), not overlays — but while one OWNS focus we still stand
+     5 │   // down the global nav shortcuts so typing / ▲▼ inside it isn't hijacked. Focus elsewhere -> shortcuts run.
+     6 │   return isDockFocused();
+     7 │ }
+     8 │ document.addEventListener('keydown', (event) => {
+     9 │   if (!quickOpen?.classList.contains('hidden')) {
+    10 │     if (handleQuickOpenKey(event)) return;
+    11 │   }
+    12 │   var usagesBox = document.getElementById('usages');
+    13 │   if (usagesBox && !usagesBox.classList.contains('hidden')) {
+    14 │     if (handleUsagesKey(event)) return;
+    15 │   }
+    16 │ 
+    17 │   // Dock controls fire regardless of focus (terminal / merged / memo) — they sit ABOVE the focus guard so
+    18 │   // they still work from inside a dock panel. Cmd/Ctrl+Shift+' maximizes the active dock; Cmd/Ctrl+Shift+/
+    19 │   // and +. open the merged views; Cmd/Ctrl+Shift+N toggles the memo. (Match event.code so IME/layout never
+    20 │   // swallows the combo.) Settings is a true overlay, so these stand down while it is up.
+    21 │   var settingsUp = (function () { var s = document.getElementById('settings-modal'); return !!(s && !s.classList.contains('hidden')); })();
+    22 │   if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.code === 'Quote') {
+    23 │     event.preventDefault();
+    24 │     toggleDockMaximized();
+    25 │     return;
+    26 │   }
+    27 │   if (!settingsUp && (event.metaKey || event.ctrlKey) && !event.altKey && (event.code === 'Slash' || event.code === 'Period' || event.key === '?' || event.key === '>')) {
+    28 │     event.preventDefault();
+    29 │     openMergedView((event.code === 'Slash' || event.key === '?') ? 'q' : 'c');
+    30 │     return;
+    31 │   }
+    32 │   if (!settingsUp && (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && (event.code === 'KeyN' || event.key === 'n' || event.key === 'N')) {
+    33 │     event.preventDefault();
+    34 │     openMemoView();
+    35 │     return;
+    36 │   }
+    37 │ 
+    38 │   // Settings overlay (or a focused merged/memo dock) captures keys: stand down the rest of the global
+    39 │   // shortcuts (Cmd+1, F7, Cmd+[/], Cmd+B, …). Each has its own Esc + editing handlers.
+    40 │   if (isFloatingModalOpen()) return;
+    41 │ 
+    42 │   if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === '1') {
+    43 │     event.preventDefault();
+    44 │     // Coming from the diff: open the file you were viewing as source so Cmd+1 lands ON it (not a stale/blank
+    45 │     // source pane), and the tree below points at the same file. Capture the path BEFORE openSourceFile flips
+    46 │     // the view (isDiffViewVisible would then be false).
+    47 │     if (isDiffViewVisible()) {
+    48 │       var dw1 = diffActiveWrapper();
+    49 │       var dn1 = dw1 && dw1.querySelector('.d2h-file-name');
+    50 │       var dpath1 = (diffCursor && diffCursor.path) || (dn1 ? (dn1.textContent || '').trim() : '');
+    51 │       if (dpath1 && sourceByPath.has(dpath1)) openSourceFile(dpath1);
+    52 │     }
+    53 │     setTab('files');
+    54 │     focusOpenFileInTree();
+    55 │     return;
+    56 │   }
+    57 │   if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === '0') {
+    58 │     event.preventDefault();
+    59 │     setTab('changes');
+    60 │     focusOpenFileInTree();
+    61 │     return;
+    62 │   }
+    63 │ 
+    64 │   // Tab / Shift+Tab move the "cursor" horizontally between the left sidebar and the right content pane.
+    65 │   if (event.key === 'Tab') {
+    66 │     const activeEl = document.activeElement;
+    67 │     const inField = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT');
+    68 │     if (!inField) {
+    69 │       event.preventDefault();
+    70 │       if (event.shiftKey) {
+    71 │         // In the diff view, Shift+Tab toggles the caret between the old/new panes (this change owns
+    72 │         // Shift+Tab L/R; plain arrows stay in-pane and Cmd/Ctrl+Arrows also cross — see diff nav).
+    73 │         if (isDiffViewVisible() && diffCursor) {
+    74 │           const tabSide = diffCursor.side === 'new' ? 'old' : 'new';
+    75 │           const tabWrap = diffWrapperByPath(diffCursor.path);
+    76 │           const tabRow = tabWrap ? diffRowAt(tabWrap, tabSide, diffCursor.rowIndex) : null;
+    77 │           if (isDiffCodeRow(tabRow)) setDiffCursor(diffCursor.path, tabSide, diffCursor.rowIndex, 0, true);
+    78 │           return;
+    79 │         }
+    80 │         focusTree(treeFocusIndex >= 0 ? treeFocusIndex : 0); // ← left: focus sidebar tree
+    81 │       } else {
+    82 │         clearTreeFocus(); // → right: hand focus back to the content pane (source caret / diff nav)
+    83 │         const openPath = document.getElementById('source-viewer')?.dataset.openPath || '';
+    84 │         if (isSourceViewerVisible() && openPath && (!viewerCursor || viewerCursor.path !== openPath)) {
+    85 │           setSourceCursor(openPath, viewerCursor ? viewerCursor.lineIndex : 0, 0, false, -1);
+    86 │         }
+    87 │       }
+    88 │       return;
+    89 │     }
+    90 │   }
+    91 │ 
+    92 │   // (Merged views Cmd/Ctrl+Shift+/ +. and the memo Cmd/Ctrl+Shift+N are handled above the focus guard so
+    93 │   // they work from inside a dock too.)
+    94 │   // "?" = question, ">" = change-request composer on the current line/selection (no modifier).
+    95 │   if (!event.altKey && !event.metaKey && !event.ctrlKey && (event.key === '?' || event.key === '>')) {
+    96 │     const ce = document.activeElement;
+    97 │     const inEditable = ce && (ce.tagName === 'INPUT' || ce.tagName === 'TEXTAREA' || ce.tagName === 'SELECT');
+    98 │     if (!inEditable) {
+    99 │       event.preventDefault();
+   100 │       openComposer(event.key === '?' ? 'q' : 'c');
+   101 │       return;
+   102 │     }
+   103 │   }
+   104 │ 
+   105 │   // "<" (Shift+,) toggles "viewed" for the current file (source openPath, else active diff file).
+   106 │   if (!event.altKey && !event.metaKey && !event.ctrlKey && event.key === '<') {
+   107 │     const ce2 = document.activeElement;
+   108 │     const inEditable2 = ce2 && (ce2.tagName === 'INPUT' || ce2.tagName === 'TEXTAREA' || ce2.tagName === 'SELECT');
+   109 │     if (!inEditable2) {
+   110 │       let vp = isSourceViewerVisible() ? (document.getElementById('source-viewer')?.dataset.openPath || '') : '';
+   111 │       if (!vp && typeof diffActiveWrapper === 'function') {
+   112 │         const vw = diffActiveWrapper();
+   113 │         const vn = vw && vw.querySelector('.d2h-file-name');
+   114 │         if (vn && vn.textContent) vp = vn.textContent.trim();
+   115 │       }
+   116 │       if (vp && currentFileSignature(vp)) {
+   117 │         event.preventDefault();
+   118 │         const willView = !isFileViewed(vp);
+   119 │         setFileViewed(vp, willView);
+   120 │         // Marking viewed hides this file's diff body — don't strand the caret on the now-blank file.
+   121 │         // Auto-advance to the next unviewed change (the user's flow: mark viewed -> jump to next).
+   122 │         // Unmarking stays put. If every file is viewed, gotoNextUnviewedFile is a no-op.
+   123 │         if (willView) gotoNextUnviewedFile(vp);
+   124 │         return;
+   125 │       }
+   126 │     }
+   127 │   }
+   128 │ 
+   129 │   // Opt/Alt + Left/Right: word-wise caret jump (source or diff view).
+   130 │   if (event.altKey && !event.metaKey && !event.ctrlKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
+   131 │     var wae = document.activeElement;
+   132 │     var wInField = wae && (wae.tagName === 'INPUT' || wae.tagName === 'TEXTAREA' || wae.tagName === 'SELECT');
+   133 │     if (!wInField && treeFocusIndex < 0) {
+   134 │       var wdir = event.key === 'ArrowRight' ? 1 : -1;
+   135 │       if (isSourceViewerVisible() && viewerCursor) { event.preventDefault(); moveSourceWord(wdir, event.shiftKey); return; }
+   136 │       if (isDiffViewVisible() && diffCursor) { event.preventDefault(); moveDiffWord(wdir, event.shiftKey); return; }
+   137 │     }
+   138 │   }
+   139 │ 
+   140 │   // PageUp/Down scroll the diff/source view. There's no focusable scroller (the diff caret is a JS cursor),
+   141 │   // and d2h-file-side-diff's horizontal scrollport even swallows vertical wheel, so handle paging explicitly.
+   142 │   // Only when the tree isn't focused — the tree pages itself in handleTreeKey below.
+   143 │   if (treeFocusIndex < 0 && (event.key === 'PageDown' || event.key === 'PageUp') && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
+   144 │     var psc = isDiffViewVisible() ? document.getElementById('diff2html-container') : (isSourceViewerVisible() ? document.getElementById('source-body') : null);
+   145 │     if (psc) { event.preventDefault(); psc.scrollTop += (event.key === 'PageDown' ? 0.9 : -0.9) * psc.clientHeight; return; }
+   146 │   }
+   147 │   // A non-Shift keystroke between the two Shifts cancels the pending double-Shift quick-open. Without this,
+   148 │   // "Shift → type something → Shift" within 300ms still popped the search, so it fired on nearly every other
+   149 │   // keystroke. Reset BEFORE the caret handlers below (they swallow arrows) so arrow keys break it too.
+   150 │   if (event.key !== 'Shift') { lastShiftAt = 0; lastShiftSide = 0; }
+   151 │   if (treeFocusIndex >= 0 && handleTreeKey(event)) return;
+   152 │   if (treeFocusIndex < 0 && !event.metaKey && !event.ctrlKey && !event.altKey && isSourceViewerVisible() && handleSourceCaretKey(event)) return;
+   153 │   if (treeFocusIndex < 0 && !event.metaKey && !event.ctrlKey && !event.altKey && isDiffViewVisible() && handleDiffCaretKey(event)) return;
+   154 │ 
+   155 │   if (event.key === 'Shift' && !event.repeat) {
+   156 │     const now = performance.now();
+   157 │     // event.location: 1 = left Shift, 2 = right Shift, 0 = unspecified.
+   158 │     // Require the SAME physical side twice (left+right never counts) within a
+   159 │     // tight 300ms window so quick-open doesn't fire on accidental or mixed
+   160 │     // Shift presses. The side !== 0 guard keeps an unknown location from ever
+   161 │     // matching itself and triggering.
+   162 │     const side = event.location;
+   163 │     if (side !== 0 && side === lastShiftSide && now - lastShiftAt < 300) {
+   164 │       event.preventDefault();
+   165 │       lastShiftAt = 0;
+   166 │       lastShiftSide = 0;
+   167 │       openQuickOpen('all');
+   168 │       return;
+   169 │     }
+   170 │     lastShiftAt = now;
+   171 │     lastShiftSide = side;
+   172 │   }
+   173 │ 
+   174 │   if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
+   175 │     event.preventDefault();
+   176 │     openQuickOpen('content');
+   177 │     return;
+   178 │   }
+   179 │   if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'e') {
+   180 │     event.preventDefault();
+   181 │     openQuickOpen('recent');
+   182 │     return;
+   183 │   }
+   184 │ 
+   185 │   if ((event.metaKey || event.altKey) && event.key === 'Enter' && isSourceViewerVisible()) {
+   186 │     const enterPath = document.getElementById('source-viewer')?.dataset.openPath || '';
+   187 │     if (isHttpFile(enterPath)) {
+   188 │       event.preventDefault();
+   189 │       runHttpAtCaret();
+   190 │       return;
+   191 │     }
+   192 │   }
+   193 │ 
+   194 │   if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === 'ArrowDown') {
+   195 │     event.preventDefault();
+   196 │     if (isSourceViewerVisible()) goToSymbolUnderCursor();
+   197 │     else openDiffFileAtCaret();
+   198 │     return;
+   199 │   }
+   200 │ 
+   201 │   if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && (event.key === 'b' || event.key === 'B')) {
+   202 │     var aeB = document.activeElement;
+   203 │     if (aeB && (aeB.tagName === 'INPUT' || aeB.tagName === 'TEXTAREA' || aeB.tagName === 'SELECT')) return;
+   204 │     event.preventDefault();
+   205 │     if (isSourceViewerVisible()) goToSymbolUnderCursor();
+   206 │     else if (isDiffViewVisible()) goToSymbolFromDiff();
+   207 │     return;
+   208 │   }
+   209 │ 
+   210 │   if ((event.metaKey || event.ctrlKey) && !event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && isSourceViewerVisible() && viewerCursor) {
+   211 │     event.preventDefault();
+   212 │     const lineEdgeFile = sourceByPath.get(viewerCursor.path);
+   213 │     if (lineEdgeFile && lineEdgeFile.embedded) {
+   214 │       const lineEdgeLines = lineEdgeFile.content.split(/\r?\n/);
+   215 │       const lineEdgeCol = event.key === 'ArrowLeft' ? 0 : (lineEdgeLines[viewerCursor.lineIndex] || '').length;
+   216 │       if (event.shiftKey) { if (!selectionAnchor) selectionAnchor = { lineIndex: viewerCursor.lineIndex, column: viewerCursor.column }; }
+   217 │       else selectionAnchor = null;
+   218 │       setSourceCursor(viewerCursor.path, viewerCursor.lineIndex, lineEdgeCol, true, -1);
+   219 │       applySourceSelection();
+   220 │     }
+   221 │     return;
+   222 │   }
+   223 │ 
+   224 │   // Diff view: Cmd/Ctrl + Left/Right goes to the line start / end; pressing it again AT the
+   225 │   // edge crosses to the adjacent pane (Left -> old, Right -> new). Plain arrows never cross.
+   226 │   if ((event.metaKey || event.ctrlKey) && !event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && isDiffViewVisible() && diffCursor) {
+   227 │     event.preventDefault();
+   228 │     const edgeWrap = diffWrapperByPath(diffCursor.path);
+   229 │     const edgeRow = edgeWrap ? diffRowAt(edgeWrap, diffCursor.side, diffCursor.rowIndex) : null;
+   230 │     const edgeLen = edgeRow ? diffLineText(edgeRow).length : 0;
+   231 │     if (event.key === 'ArrowLeft') {
+   232 │       if (diffCursor.column > 0) {
+   233 │         setDiffCursor(diffCursor.path, diffCursor.side, diffCursor.rowIndex, 0, true); // -> line start
+   234 │       } else if (diffCursor.side === 'new') { // already at start -> cross to old (left)
+   235 │         const oldRow = edgeWrap ? diffRowAt(edgeWrap, 'old', diffCursor.rowIndex) : null;
+   236 │         if (isDiffCodeRow(oldRow)) setDiffCursor(diffCursor.path, 'old', diffCursor.rowIndex, diffLineText(oldRow).length, true);
+   237 │       }
+   238 │     } else { // ArrowRight
+   239 │       if (diffCursor.column < edgeLen) {
+   240 │         setDiffCursor(diffCursor.path, diffCursor.side, diffCursor.rowIndex, edgeLen, true); // -> line end
+   241 │       } else if (diffCursor.side === 'old') { // already at end -> cross to new (right)
+   242 │         const newRow = edgeWrap ? diffRowAt(edgeWrap, 'new', diffCursor.rowIndex) : null;
+   243 │         if (isDiffCodeRow(newRow)) setDiffCursor(diffCursor.path, 'new', diffCursor.rowIndex, 0, true);
+   244 │       }
+   245 │     }
+   246 │     return;
+   247 │   }
+   248 │ 
+   249 │   // Cmd/Ctrl+[ / ] walk the cursor-position history (back / forward), like an editor's Go Back/Forward.
+   250 │   if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && (event.key === '[' || event.key === ']' || event.key === '{' || event.key === '}')) {
+   251 │     if (isSourceViewerVisible() && sourceTabs.length > 1) { event.preventDefault(); cycleSourceTab((event.key === '[' || event.key === '{') ? -1 : 1); return; }
+   252 │   }
+   253 │   if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && (event.key === '[' || event.key === ']')) {
+   254 │     var navEl = document.activeElement;
+   255 │     var navInField = navEl && (navEl.tagName === 'INPUT' || navEl.tagName === 'TEXTAREA' || navEl.tagName === 'SELECT');
+   256 │     if (!navInField) {
+   257 │       event.preventDefault();
+   258 │       if (event.key === '[') navBack(); else navForward();
+   259 │       return;
+   260 │     }
+   261 │   }
+   262 │ 
+   263 │   if (event.key === 'F7' && !event.metaKey && !event.ctrlKey && !event.altKey) {
+   264 │     event.preventDefault();
+   265 │     const delta = event.shiftKey ? -1 : 1;
+   266 │     const sourceViewer = document.getElementById('source-viewer');
+   267 │     // Forward F7 from the source view enters the diff at the open file's own hunk, so the reviewer lands
+   268 │     // where they were reading. Shift+F7 — and any file with no hunk of its own — falls through to plain
+   269 │     // prev/next-change navigation across the whole diff.
+   270 │     if (delta > 0 && sourceViewer && !sourceViewer.classList.contains('hidden')) {
+   271 │       const sp = sourceViewer.dataset.openPath || '';
+   272 │       const sourceHunk = firstHunkForPath(sp);
+   273 │       // Enter the diff at the open file's own hunk — UNLESS it's already viewed. A viewed file's diff body
+   274 │       // is hidden (display:none), so landing on it blanks the content and F7 appears stuck; fall through to
+   275 │       // next() instead so we skip to an unviewed change.
+   276 │       if (sourceHunk >= 0 && !isFileViewed(sp)) {
+   277 │         setActive(sourceHunk);
+   278 │         return;
+   279 │       }
+   280 │     }
+   281 │     next(delta);
+   282 │   }
+   283 │ });
+   284 │ 
+   285 │ quickInput?.addEventListener('input', () => renderQuickOpenResults());
+   286 │ quickResults?.addEventListener('mousemove', (event) => {
+   287 │   const item = event.target.closest?.('.quick-open-item');
+   288 │   if (!item) return;
+   289 │   quickActive = Number(item.dataset.index || 0);
+   290 │   updateQuickActive();
+   291 │ });
+   292 │ quickResults?.addEventListener('click', (event) => {
+   293 │   const item = event.target.closest?.('.quick-open-item');
+   294 │   if (!item) return;
+   295 │   const index = Number(item.dataset.index || 0);
+   296 │   openQuickItem(quickItems[index]);
+   297 │ });
+   298 │ quickOpen?.addEventListener('click', (event) => {
+   299 │   if (event.target === quickOpen) closeQuickOpen();
+   300 │ });
+   301 │ document.getElementById('usages-results')?.addEventListener('mousemove', function (event) {
+   302 │   var it = event.target.closest && event.target.closest('.usage-item');
+   303 │   if (!it) return;
+   304 │   usageActive = Number(it.dataset.index || 0);
+   305 │   updateUsageActive();
+   306 │ });
+   307 │ document.getElementById('usages-results')?.addEventListener('click', function (event) {
+   308 │   var it = event.target.closest && event.target.closest('.usage-item');
+   309 │   if (!it) return;
+   310 │   openUsageItem(usageItems[Number(it.dataset.index || 0)]);
+   311 │ });
+   312 │ document.getElementById('usages')?.addEventListener('click', function (event) {
+   313 │   if (event.target && event.target.id === 'usages') closeUsages();
+   314 │ });
+   315 │ 
+   316 │ // Delegated (like #files-panel below) so it survives the in-place diff update that re-captures `links`
+   317 │ // on every watch tick — per-element listeners would be lost on the new nodes, and then Cmd+0 → arrow →
+   318 │ // Enter (which calls row.click()) would silently do nothing.
+   319 │ document.getElementById('changes-panel')?.addEventListener('click', (event) => {
+   320 │   const link = event.target && event.target.closest ? event.target.closest('.file-link') : null;
+   321 │   if (!link) return;
+   322 │   showDiffView(false);
+   323 │   const target = Number(link.dataset.hunk);
+   324 │   if (!Number.isNaN(target) && target >= 0 && target < hunkTotal()) {
+   325 │     event.preventDefault();
+   326 │     setActive(target);
+   327 │   }
+   328 │ });
+   329 │ 
+   330 │ // Delegated so it works whether the tree is inline (small repos) or materialized later (big repos).
+   331 │ document.getElementById('files-panel')?.addEventListener('click', (event) => {
+   332 │   const link = event.target && event.target.closest ? event.target.closest('.source-link') : null;
+   333 │   if (link && link.dataset.sourceFile) openSourceFile(link.dataset.sourceFile);
+   334 │ });
+   335 │ 
+   336 │ document.querySelectorAll('.tab').forEach((button) => {
+   337 │   button.addEventListener('click', () => setTab(button.dataset.tab || 'changes'));
+   338 │ });
+   339 │ 
+   340 │ // Activity rail (IntelliJ-style): click an icon to navigate/toggle its view. Terminal + settings buttons
+   341 │ // carry no data-view — they keep their own id-based handlers (terminal toggle / settings gear).
+   342 │ document.querySelector('.activity-rail')?.addEventListener('click', (event) => {
+   343 │   const btn = event.target.closest && event.target.closest('.rail-btn[data-view]');
+   344 │   if (!btn) return;
+   345 │   const view = btn.dataset.view;
+   346 │   if (view === 'changes') { setTab('changes'); if (!isDiffViewVisible()) showDiffView(false); }
+   347 │   else if (view === 'files') { setTab('files'); }
+   348 │   else if (view === 'q' || view === 'c') { toggleMergedRail(view); }
+   349 │   else if (view === 'memo') { openMemoView(); } // openMemoView already toggles
+   350 │   syncRail();
+   351 │ });
+   352 │ 
+   353 │ document.getElementById('back-to-diff')?.addEventListener('click', () => showDiffView(true));
+   354 │ document.getElementById('source-tabs')?.addEventListener('click', function (event) {
+   355 │   var closeBtn = event.target && event.target.closest && event.target.closest('.source-tab-close');
+   356 │   if (closeBtn) { event.stopPropagation(); event.preventDefault(); closeSourceTab(closeBtn.getAttribute('data-close-path')); return; }
+   357 │   var tab = event.target && event.target.closest && event.target.closest('.source-tab');
+   358 │   if (tab) openSourceFile(tab.getAttribute('data-tab-path'));
+   359 │ });
+   360 │ document.getElementById('diff-viewed-toggle')?.addEventListener('click', function () {
+   361 │   var btn = document.getElementById('diff-viewed-toggle');
+   362 │   var path = btn ? (btn.dataset.file || '') : '';
+   363 │   if (path) setFileViewed(path, !isFileViewed(path));
+   364 │ });
+   365 │ document.getElementById('source-body')?.addEventListener('click', handleSourceClick);
+   366 │ document.getElementById('source-body')?.addEventListener('click', function (event) {
+   367 │   var img = event.target && event.target.closest && event.target.closest('.image-preview');
+   368 │   if (img) openLightbox(img.getAttribute('src'), img.getAttribute('alt'));
+   369 │ });
+   370 │ document.addEventListener('keydown', function (event) {
+   371 │   if (event.key === 'Escape' && lightboxOpen()) { event.preventDefault(); event.stopPropagation(); closeLightbox(); }
+   372 │ }, true);
+   373 │ document.addEventListener('copy', handleSourceCopy);
+   374 │ 
+   375 │ applyI18n(); // first paint already shows English (inline); this swaps to the saved locale before the rest of init renders dynamic text
+   376 │ populateHttpEnvSelect();
+   377 │ if (!REVIEW_LAZY_LOAD) scheduleSymbolIndex(); // non-lazy indexes when idle; lazy-LOAD defers the (large) source blob + index to the first source-view open / go-to-def
+   378 │ const restored = restoreUiState();
+   379 │ if (!restored) {
+   380 │   const initial = location.hash.match(/^#hunk-(\d+)$/);
+   381 │   const hasDiff = Boolean(document.querySelector('#diff2html-container .d2h-file-wrapper'));
+   382 │   if (initial) setActive(Number(initial[1]), false);
+   383 │   // Clean tree (nothing to review): open a file (README first) instead of staring at an empty diff.
+   384 │   else if (!hasDiff) openDefaultSourceFile();
+   385 │   else if (REVIEW_LAZY_LOAD) showDiffView(false); // big repos with changes: open to the diff (Changes); the source tree stays deferred until the Files tab is opened
+   386 │   else openDefaultSourceFile();
+   387 │ }
+   388 │ initSourceTreeFolds();
+   389 │ syncRail(); // reflect the initial view on the activity rail
+   390 │ // Electron receives live updates over IPC (monacoriMenu.onDiffUpdate); only serve/browser needs the HTTP
+   391 │ // poller. Under file:// its fetch just fails every 1.5s for the app's whole life, so skip it in Electron.
+   392 │ if (watchEnabled && !(window.monacoriMenu && typeof window.monacoriMenu.onDiffUpdate === 'function')) {
+   393 │   setInterval(checkForLiveUpdate, 1500);
+   394 │ }
+   395 │ window.addEventListener('beforeunload', saveUiState);
+   396 │ 
+   397 │ // First render has painted — drop the boot overlay (it bridged the blank gap right after loadFile). Two
+   398 │ // rAFs so the spinner stays until the diff/tree are actually on screen, then a short fade-out.
+   399 │ (function () {
+   400 │   var ov = document.getElementById('boot-overlay');
+   401 │   if (!ov) return;
+   402 │   requestAnimationFrame(function () {
+   403 │     requestAnimationFrame(function () {
+   404 │       ov.classList.add('hide');
+   405 │       setTimeout(function () { ov.remove(); }, 240);
+   406 │     });
+   407 │   });
+   408 │ })();
+   409 │ 
+   410 │ (function setupSidebarResize() {
+   411 │   const resizer = document.querySelector('.sidebar-resizer');
+   412 │   if (!resizer) return;
+   413 │   const sidebarKey = 'monacori-sidebar-width:' + location.pathname;
+   414 │   const saved = localStorage.getItem(sidebarKey);
+   415 │   if (saved) document.documentElement.style.setProperty('--sidebar-width', saved);
+   416 │   let resizing = false;
+   417 │   resizer.addEventListener('mousedown', (event) => {
+   418 │     resizing = true;
+   419 │     resizer.classList.add('resizing');
+   420 │     document.body.style.userSelect = 'none';
+   421 │     event.preventDefault();
+   422 │   });
+   423 │   document.addEventListener('mousemove', (event) => {
+   424 │     if (!resizing) return;
+   425 │     // Subtract the activity rail's width: the sidebar starts to its right, so its width is the cursor X
+   426 │     // minus the rail offset (not clientX itself, which would over-size it by the rail width).
+   427 │     const railW = parseFloat(getComputedStyle(document.body).getPropertyValue('--rail-width')) || 0;
+   428 │     const width = Math.min(640, Math.max(180, event.clientX - railW));
+   429 │     document.documentElement.style.setProperty('--sidebar-width', width + 'px');
+   430 │   });
+   431 │   document.addEventListener('mouseup', () => {
+   432 │     if (!resizing) return;
+   433 │     resizing = false;
+   434 │     resizer.classList.remove('resizing');
+   435 │     document.body.style.userSelect = '';
+   436 │     try { localStorage.setItem(sidebarKey, getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width').trim()); } catch (e) {}
+   437 │   });
+   438 │ })();
+   439 │ 
+   440 │ (function setupDiffCaret() {
+   441 │   const container = document.getElementById('diff2html-container');
+   442 │   if (!container) return;
+   443 │   // No contenteditable: the diff caret is the JS diffCursor. A native contenteditable caret
+   444 │   // would render a second blinking cursor alongside it. Text selection (for comment capture)
+   445 │   // still works on non-editable content.
+   446 │   container.setAttribute('aria-readonly', 'true');
+   447 │   container.querySelectorAll('.d2h-code-side-linenumber, .d2h-code-linenumber, .d2h-code-line-prefix').forEach((el) => el.setAttribute('contenteditable', 'false'));
+   448 │   const inComment = (event) => Boolean(event.target && event.target.closest && event.target.closest('.mc-comment-row'));
+   449 │   const block = (event) => { if (inComment(event)) return; event.preventDefault(); };
+   450 │   container.addEventListener('focusin', (event) => { if (!inComment(event)) clearTreeFocus(); });
+   451 │   container.addEventListener('mousedown', (event) => { if (!inComment(event)) clearTreeFocus(); });
+   452 │   container.addEventListener('beforeinput', block);
+   453 │   container.addEventListener('paste', block);
+   454 │   container.addEventListener('drop', block);
+   455 │   container.addEventListener('dragstart', block);
+   456 │   container.addEventListener('keydown', (event) => {
+   457 │     if (inComment(event)) return;
+   458 │     if (event.metaKey || event.ctrlKey || event.altKey) return;
+   459 │     if (event.key.length === 1 || event.key === 'Enter' || event.key === 'Backspace' || event.key === 'Delete' || event.key === 'Tab') {
+   460 │       event.preventDefault();
+   461 │     }
+   462 │   });
+   463 │   container.addEventListener('click', (event) => {
+   464 │     if (inComment(event)) return;
+   465 │     const info = diffRowInfoFromNode(event.target);
+   466 │     if (info && info.path) setDiffCursor(info.path, info.side, info.rowIndex, 0, false);
+   467 │   });
+   468 │   ensureDiffCursor();
+   469 │ })();
+   470 │ 
```
