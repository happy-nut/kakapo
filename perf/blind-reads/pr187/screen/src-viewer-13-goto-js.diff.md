# src/viewer/13-goto.js

394 lines — +257 −10.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 115 unchanged lines folded ⋯
    116 │   if (window.kakapoApp && typeof window.kakapoApp.openTerminal === 'function') {
    117 │     items.push({ label: t('menu.openTerminal'), onSelect: function () { try { window.kakapoApp.openTerminal(path); } catch (e) {} } });
    118 │   }
    119 │   showCustomDropdown(Math.round(r.left + 14), Math.round(r.bottom + 2), items, Math.round(r.top));
    120 │ }
    121 │ 
-       │ // Files mode (Cmd+1): a line-number context menu opens the commits that actually changed that line.
-       │ // Event delegation survives source re-renders caused by caret moves, folding, Markdown/raw toggles, and
-       │ // watch refreshes. Code-cell right-click keeps the platform's normal text context menu.
+   122 │ // IntelliJ-style file blame: the line-number gutter expands in place to show date + author. Attribution
+   123 │ // remains attached to its source tab across folding/raw repaints, and clicking an attribution reuses the
+   124 │ // existing read-only commit-diff workspace instead of opening a second line-history list.
+   125 │ function buildBlameAgeBuckets(records) {
+   126 │   var rows = Array.isArray(records) ? records : [];
+   127 │   var dated = rows.map(function (record) {
+   128 │     var time = Date.parse(String(record && record.date || '') + 'T00:00:00Z');
+   129 │     return { hash: String(record && record.hash || ''), time: time };
+   130 │   }).filter(function (entry) { return entry.hash && Number.isFinite(entry.time); });
+   131 │   if (!dated.length) return new Map();
+   132 │   var newest = Math.max.apply(Math, dated.map(function (entry) { return entry.time; }));
+   133 │   var oldest = Math.min.apply(Math, dated.map(function (entry) { return entry.time; }));
+   134 │   var span = Math.max(1, newest - oldest);
+   135 │   var result = new Map();
+   136 │   dated.forEach(function (entry) {
+   137 │     result.set(entry.hash, Math.max(0, Math.min(4, Math.round(((newest - entry.time) / span) * 4))));
+   138 │   });
+   139 │   return result;
+   140 │ }
+   141 │ 
+   142 │ var sourceBlamePath = '';
+   143 │ var sourceBlameLines = null;
+   144 │ var sourceBlameAges = new Map();
+   145 │ var sourceBlameLoadSeq = 0;
+   146 │ 
+   147 │ function sourceBlameEnabled(path) { return !!path && sourceBlamePath === path; }
+   148 │ 
+   149 │ function clearSourceBlamePaint() {
+   150 │   var body = document.getElementById('source-body');
+   151 │   if (!body) return;
+   152 │   body.classList.remove('source-blame-visible', 'source-blame-loading');
+   153 │ }
+   154 │ 
+   155 │ function hideSourceBlame(path) {
+   156 │   if (path && sourceBlamePath !== path) return;
+   157 │   sourceBlameLoadSeq += 1;
+   158 │   sourceBlamePath = '';
+   159 │   sourceBlameLines = null;
+   160 │   sourceBlameAges = new Map();
+   161 │   clearSourceBlamePaint();
+   162 │   var viewer = document.getElementById('source-viewer');
+   163 │   var openPath = viewer && viewer.dataset.openPath || '';
+   164 │   if (openPath && typeof openSourceFile === 'function') openSourceFile(openPath, false, { scrollTree: false });
+   165 │ }
+   166 │ 
+   167 │ function applySourceBlameIfActive(path) {
+   168 │   var body = document.getElementById('source-body');
+   169 │   if (!body || !sourceBlameEnabled(path) || !sourceBlameLines) return;
+   170 │   body.classList.remove('source-blame-loading');
+   171 │   body.classList.add('source-blame-visible');
+   172 │   body.querySelectorAll('.source-row[data-line-index] > .num').forEach(function (cell) {
+   173 │     var row = cell.closest('.source-row[data-line-index]');
+   174 │     var lineIndex = Number(row && row.dataset.lineIndex);
+   175 │     var record = sourceBlameLines.get(lineIndex + 1);
+   176 │     var label = cell.textContent || String(lineIndex + 1);
+   177 │     var numberHtml = '<span class="source-line-number">' + escapeHtml(label) + '</span>';
+   178 │     if (!record) {
+   179 │       cell.innerHTML = '<span class="source-blame-entry source-blame-empty"></span>' + numberHtml;
+   180 │       return;
+   181 │     }
+   182 │     var zeroHash = /^0+$/.test(record.hash || '');
+   183 │     var ageClass = ' mc-blame-age-' + (sourceBlameAges.get(record.hash) || 0);
+   184 │     var title = [record.summary, record.hash && record.hash.slice(0, 10)].filter(Boolean).join(' · ');
+   185 │     var content = '<span class="source-blame-date">' + escapeHtml(record.date || '—') + '</span>'
+   186 │       + '<span class="source-blame-author">' + escapeHtml(record.author || '—') + '</span>';
+   187 │     cell.innerHTML = (zeroHash
+   188 │       ? '<span class="source-blame-entry source-blame-uncommitted' + ageClass + '" title="' + escapeHtml(title) + '">' + content + '</span>'
+   189 │       : '<button type="button" class="source-blame-entry' + ageClass + '" data-blame-sha="' + escapeHtml(record.hash) + '" data-blame-path="' + escapeHtml(path) + '" title="' + escapeHtml(title) + '">' + content + '</button>') + numberHtml;
+   190 │   });
+   191 │ }
+   192 │ 
+   193 │ function showSourceBlame(path) {
+   194 │   if (!path || !window.kakapoGit || typeof window.kakapoGit.blame !== 'function') return;
+   195 │   sourceBlamePath = path;
+   196 │   sourceBlameLines = null;
+   197 │   var body = document.getElementById('source-body');
+   198 │   if (body) body.classList.add('source-blame-loading');
+   199 │   var seq = ++sourceBlameLoadSeq;
+   200 │   Promise.resolve(window.kakapoGit.blame({ path: path })).then(function (records) {
+   201 │     if (seq !== sourceBlameLoadSeq || sourceBlamePath !== path) return;
+   202 │     var rows = Array.isArray(records) ? records : [];
+   203 │     sourceBlameLines = new Map(rows.map(function (record) { return [Number(record.line), record]; }));
+   204 │     sourceBlameAges = buildBlameAgeBuckets(rows);
+   205 │     applySourceBlameIfActive(path);
+   206 │   }, function () {
+   207 │     if (seq === sourceBlameLoadSeq) hideSourceBlame(path);
+   208 │   });
+   209 │ }
+   210 │ 
+   211 │ // Called after source-table repaints (folding, Markdown/raw switching, and watch updates).
+   212 │ function refreshSourceBlamePaint(path) {
+   213 │   clearSourceBlamePaint();
+   214 │   applySourceBlameIfActive(path);
+   215 │ }
+   216 │ 
+   217 │ // Files mode (Cmd+1): right-clicking any line number toggles the inline blame columns.
    218 │ (function wireSourceLineHistoryMenu() {
    219 │   var body = document.getElementById('source-body');
    220 │   if (!body) return;
    221 │   body.addEventListener('contextmenu', function (event) {
    222 │     var number = event.target && event.target.closest ? event.target.closest('.source-row .num') : null;
    223 │     var row = number && number.closest ? number.closest('.source-row[data-line-index]') : null;
    224 │     var viewer = document.getElementById('source-viewer');
    225 │     var path = viewer && viewer.dataset.openPath || '';
-       │     if (!row || !path || !window.kakapoGit || typeof window.kakapoGit.lineLog !== 'function') return;
-       │     var line = Number(row.dataset.lineIndex) + 1;
-       │     if (!(line >= 1)) return;
+   226 │     if (!row || !path || !window.kakapoGit || typeof window.kakapoGit.blame !== 'function') return;
+   227 │     event.preventDefault();
+   228 │     event.stopPropagation();
+   229 │     showCustomDropdown(event.clientX, event.clientY, [{
+   230 │       label: t(sourceBlameEnabled(path) ? 'menu.hideLineHistory' : 'menu.showLineHistory'),
+   231 │       onSelect: function () {
+   232 │         if (sourceBlameEnabled(path)) hideSourceBlame(path);
+   233 │         else showSourceBlame(path);
+   234 │       },
+   235 │     }], event.clientY);
+   236 │   });
+   237 │ })();
+   238 │ 
+   239 │ // Diff blame uses the same read-only commit workspace, but keeps each logical line number attached to its
+   240 │ // code edge. The base pane is code | line | date | author; the working pane is date | author | line | code.
+   241 │ // Loading both revisions avoids attributing base-only lines to the current working tree.
+   242 │ var diffBlamePath = '';
+   243 │ var diffBlameLines = { old: null, new: null };
+   244 │ var diffBlameAges = new Map();
+   245 │ var diffBlameLoading = false;
+   246 │ var diffBlameLoadSeq = 0;
+   247 │ 
+   248 │ function diffBlameEnabled(path) { return !!path && diffBlamePath === path; }
+   249 │ 
+   250 │ function diffBlameWrapperPath(wrapper) {
+   251 │   if (!wrapper) return '';
+   252 │   if (typeof diffWrapperPathKey === 'function') return diffWrapperPathKey(wrapper);
+   253 │   return (wrapper.dataset && wrapper.dataset.path) || '';
+   254 │ }
+   255 │ 
+   256 │ function syncDiffBlameWrapper(wrapper) {
+   257 │   if (!wrapper || !wrapper.classList) return;
+   258 │   // Blame belongs to the live Review workspace only. Commit diffs reuse the same layered diff renderer,
+   259 │   // but must open clean instead of inheriting the annotation state of the file that launched them.
+   260 │   var reviewWrapper = !!(wrapper.closest && wrapper.closest('#diff2html-container'));
+   261 │   var active = reviewWrapper && diffBlameEnabled(diffBlameWrapperPath(wrapper));
+   262 │   wrapper.classList.toggle('mc-diff-blame-loading', active && diffBlameLoading);
+   263 │   wrapper.classList.toggle('mc-diff-blame-visible', active && !diffBlameLoading && !!diffBlameLines.old && !!diffBlameLines.new);
+   264 │   wrapper.querySelectorAll('.mc-diff-gutter-layer').forEach(function (layer) {
+   265 │     layer.setAttribute('aria-hidden', active ? 'false' : 'true');
+   266 │   });
+   267 │ }
+   268 │ 
+   269 │ function diffBlameSideName(side, wrapper) {
+   270 │   var tables = typeof diffSideTables === 'function' ? diffSideTables(wrapper) : { left: null, right: null };
+   271 │   return side === tables.left ? 'old' : 'new';
+   272 │ }
+   273 │ 
+   274 │ function diffBlameEntryHtml(record, path) {
+   275 │   if (!record) return '<span class="mc-diff-blame-entry mc-diff-blame-empty"></span>';
+   276 │   var zeroHash = /^0+$/.test(record.hash || '');
+   277 │   var ageClass = ' mc-blame-age-' + (diffBlameAges.get(record.hash) || 0);
+   278 │   var title = [record.summary, record.hash && record.hash.slice(0, 10)].filter(Boolean).join(' · ');
+   279 │   var content = '<span class="mc-diff-blame-date">' + escapeHtml(record.date || '—') + '</span>'
+   280 │     + '<span class="mc-diff-blame-author">' + escapeHtml(record.author || '—') + '</span>';
+   281 │   return zeroHash
+   282 │     ? '<span class="mc-diff-blame-entry mc-diff-blame-uncommitted' + ageClass + '" title="' + escapeHtml(title) + '">' + content + '</span>'
+   283 │     : '<button type="button" class="mc-diff-blame-entry' + ageClass + '" data-blame-sha="' + escapeHtml(record.hash) + '" data-blame-path="' + escapeHtml(path) + '" title="' + escapeHtml(title) + '">' + content + '</button>';
+   284 │ }
+   285 │ 
+   286 │ function decorateDiffBlameGutterItem(item, entry, side) {
+   287 │   var wrapper = side && side.closest ? side.closest('.d2h-file-wrapper') : null;
+   288 │   var path = diffBlameWrapperPath(wrapper);
+   289 │   var reviewWrapper = !!(wrapper && wrapper.closest && wrapper.closest('#diff2html-container'));
+   290 │   var active = reviewWrapper && diffBlameEnabled(path) && !diffBlameLoading && diffBlameLines.old && diffBlameLines.new;
+   291 │   var lineHtml = '<span class="mc-diff-line-number">' + escapeHtml(entry.lineNumber) + '</span>';
+   292 │   if (!active) {
+   293 │     if (item.dataset.blamePaint !== 'number:' + entry.lineNumber) item.innerHTML = lineHtml;
+   294 │     item.dataset.blamePaint = 'number:' + entry.lineNumber;
+   295 │     return;
+   296 │   }
+   297 │   var sideName = diffBlameSideName(side, wrapper);
+   298 │   var record = diffBlameLines[sideName].get(Number(entry.lineNumber));
+   299 │   var recordKey = record ? [record.hash, record.date, record.author].join(':') : 'empty';
+   300 │   var paintKey = sideName + ':' + entry.lineNumber + ':' + recordKey;
+   301 │   if (item.dataset.blamePaint === paintKey) return;
+   302 │   var blameHtml = diffBlameEntryHtml(record, path);
+   303 │   item.innerHTML = sideName === 'old' ? lineHtml + blameHtml : blameHtml + lineHtml;
+   304 │   item.dataset.blamePaint = paintKey;
+   305 │ }
+   306 │ 
+   307 │ function refreshDiffBlamePath(path) {
+   308 │   var wrapper = typeof diffWrapperByPath === 'function' ? diffWrapperByPath(path) : null;
+   309 │   if (!wrapper) return;
+   310 │   syncDiffBlameWrapper(wrapper);
+   311 │   if (typeof refreshLayeredDiffGutters === 'function') refreshLayeredDiffGutters(wrapper);
+   312 │   if (typeof invalidateAsymmetricDiffGeometry === 'function') invalidateAsymmetricDiffGeometry(wrapper);
+   313 │ }
+   314 │ 
+   315 │ function hideDiffBlame(path) {
+   316 │   if (path && !diffBlameEnabled(path)) return;
+   317 │   var previous = diffBlamePath;
+   318 │   diffBlameLoadSeq += 1;
+   319 │   diffBlamePath = '';
+   320 │   diffBlameLines = { old: null, new: null };
+   321 │   diffBlameAges = new Map();
+   322 │   diffBlameLoading = false;
+   323 │   if (previous) refreshDiffBlamePath(previous);
+   324 │ }
+   325 │ 
+   326 │ function showDiffBlame(path) {
+   327 │   if (!path || !window.kakapoGit || typeof window.kakapoGit.blame !== 'function') return;
+   328 │   var previous = diffBlamePath;
+   329 │   diffBlamePath = path;
+   330 │   diffBlameLines = { old: null, new: null };
+   331 │   diffBlameAges = new Map();
+   332 │   diffBlameLoading = true;
+   333 │   if (previous && previous !== path) refreshDiffBlamePath(previous);
+   334 │   refreshDiffBlamePath(path);
+   335 │   var seq = ++diffBlameLoadSeq;
+   336 │   Promise.all([
+   337 │     Promise.resolve(window.kakapoGit.blame({ path: path, side: 'old' })),
+   338 │     Promise.resolve(window.kakapoGit.blame({ path: path, side: 'new' })),
+   339 │   ]).then(function (records) {
+   340 │     if (seq !== diffBlameLoadSeq || !diffBlameEnabled(path)) return;
+   341 │     var oldRows = Array.isArray(records[0]) ? records[0] : [];
+   342 │     var newRows = Array.isArray(records[1]) ? records[1] : [];
+   343 │     diffBlameLines = {
+   344 │       old: new Map(oldRows.map(function (record) { return [Number(record.line), record]; })),
+   345 │       new: new Map(newRows.map(function (record) { return [Number(record.line), record]; })),
+   346 │     };
+   347 │     diffBlameAges = buildBlameAgeBuckets(oldRows.concat(newRows));
+   348 │     diffBlameLoading = false;
+   349 │     refreshDiffBlamePath(path);
+   350 │   }, function () {
+   351 │     if (seq === diffBlameLoadSeq) hideDiffBlame(path);
+   352 │   });
+   353 │ }
+   354 │ 
+   355 │ function diffGutterHitAt(side, clientX, clientY) {
+   356 │   var gutter = side && side.querySelector ? side.querySelector('.mc-diff-gutter-layer') : null;
+   357 │   if (!gutter) return false;
+   358 │   var rect = gutter.getBoundingClientRect();
+   359 │   if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
+   360 │   return Array.prototype.some.call(gutter.querySelectorAll('.mc-diff-gutter-number'), function (row) {
+   361 │     var rowRect = row.getBoundingClientRect();
+   362 │     return clientY >= rowRect.top && clientY <= rowRect.bottom;
+   363 │   });
+   364 │ }
+   365 │ 
+   366 │ (function wireDiffLineHistoryMenu() {
+   367 │   var container = document.getElementById('diff2html-container');
+   368 │   if (!container) return;
+   369 │   container.addEventListener('contextmenu', function (event) {
+   370 │     var side = event.target && event.target.closest ? event.target.closest('.d2h-file-side-diff') : null;
+   371 │     var wrapper = side && side.closest ? side.closest('.d2h-file-wrapper') : null;
+   372 │     var path = diffBlameWrapperPath(wrapper);
+   373 │     if (!side || !path || !diffGutterHitAt(side, event.clientX, event.clientY)
+   374 │       || !window.kakapoGit || typeof window.kakapoGit.blame !== 'function') return;
    375 │     event.preventDefault();
    376 │     event.stopPropagation();
    377 │     showCustomDropdown(event.clientX, event.clientY, [{
-       │       label: t('menu.showLineHistory'),
+   378 │       label: t(diffBlameEnabled(path) ? 'menu.hideLineHistory' : 'menu.showLineHistory'),
    379 │       onSelect: function () {
-       │         if (window.__kakapoHistory && typeof window.__kakapoHistory.openLine === 'function') {
-       │           window.__kakapoHistory.openLine(path, line);
-       │         }
+   380 │         if (diffBlameEnabled(path)) hideDiffBlame(path);
+   381 │         else showDiffBlame(path);
    382 │       },
    383 │     }], event.clientY);
    384 │   });
+   385 │   container.addEventListener('click', function (event) {
+   386 │     var blameEntry = event.target && event.target.closest ? event.target.closest('[data-blame-sha]') : null;
+   387 │     if (!blameEntry) return;
+   388 │     event.preventDefault();
+   389 │     event.stopPropagation();
+   390 │     if (window.__kakapoHistory && typeof window.__kakapoHistory.openCommit === 'function') {
+   391 │       window.__kakapoHistory.openCommit(blameEntry.dataset.blameSha, blameEntry.dataset.blamePath || '');
+   392 │     }
+   393 │   });
    394 │ })();
```
