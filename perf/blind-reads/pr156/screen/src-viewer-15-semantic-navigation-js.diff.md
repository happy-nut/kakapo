# src/viewer/15-semantic-navigation.js

A file this change creates — +296 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
+     1 │ // Semantic navigation controller. Source rendering owns caret state; this slice translates that state into
+     2 │ // project-analysis requests and hands multiple results to the semantic presenter in 16-semantic-peek.js.
+     3 │ // Standalone reviews retain a bounded in-memory fallback without coupling it back into source rendering.
+     4 │ function wordAtCursor() {
+     5 │   if (!viewerCursor) return null;
+     6 │   const file = sourceByPath.get(viewerCursor.path);
+     7 │   if (!file || !file.embedded) return null;
+     8 │   const line = file.content.split(/\r?\n/)[viewerCursor.lineIndex] || '';
+     9 │   const column = Math.max(0, Math.min(viewerCursor.column, line.length));
+    10 │   const identifier = /[A-Za-z_$][A-Za-z0-9_$]*/g;
+    11 │   let match = null;
+    12 │   while ((match = identifier.exec(line))) {
+    13 │     const start = match.index;
+    14 │     const end = start + match[0].length;
+    15 │     if (column >= start && column <= end) {
+    16 │       return { name: match[0], path: viewerCursor.path, lineIndex: viewerCursor.lineIndex, column: start };
+    17 │     }
+    18 │   }
+    19 │   return null;
+    20 │ }
+    21 │ 
+    22 │ function goToSymbolUnderCursor() {
+    23 │   const symbol = wordAtCursor();
+    24 │   if (symbol) goToDefOrUsages(symbol.name, symbol);
+    25 │   else showSemanticNavigationFailure('symbol');
+    26 │ }
+    27 │ function showSemanticNavigationFailure(kind, name) {
+    28 │   var key = kind === 'references' ? 'monaco.referencesNotFound'
+    29 │     : kind === 'implementation' ? 'monaco.implementationNotFound'
+    30 │       : kind === 'symbol' ? 'monaco.noSymbol' : 'monaco.definitionNotFound';
+    31 │   var message = t(key).replace('{symbol}', String(name || ''));
+    32 │   if (typeof closeSemanticPeek === 'function') closeSemanticPeek();
+    33 │   showCaretHint(message);
+    34 │ }
+    35 │ // Cmd+B: on a declaration, show its usages (navigate if there's only one); elsewhere, go to the definition.
+    36 │ async function goToDefOrUsages(name, explicitLoc) {
+    37 │   if (!name) { showSemanticNavigationFailure('symbol'); return; }
+    38 │   var loc = explicitLoc || caretSourceLoc();
+    39 │   var response = await queryProjectAnalysis('definition', name, loc);
+    40 │   if (response && response.ok) {
+    41 │     var defs = response.locations || [];
+    42 │     if (defs.length > 1 && typeof openSemanticPeek === 'function') {
+    43 │       openSemanticPeek(name, defs, response, 'definition');
+    44 │       return;
+    45 │     }
+    46 │     var def = defs[0];
+    47 │     if (def && loc && def.path === loc.path && def.lineIndex === loc.lineIndex) {
+    48 │       var refs = await queryProjectAnalysis('references', name, loc);
+    49 │       openAnalysisUsages(name, refs && refs.locations || [], refs, 'references');
+    50 │       return;
+    51 │     }
+    52 │     if (def) { openSourceAt(def.path, def.lineIndex, def.column); return; }
+    53 │   }
+    54 │   // Standalone HTML has no main-process analyzer. Keep a small in-memory scan for that mode only.
+    55 │   var def = findSymbolDefinition(name);
+    56 │   if (def && loc && def.path === loc.path && def.lineIndex === loc.lineIndex) {
+    57 │     openUsages(name, def);
+    58 │     return;
+    59 │   }
+    60 │   if (def) { openSourceAt(def.path, def.lineIndex, def.column); return; }
+    61 │   showSemanticNavigationFailure('definition', name);
+    62 │ }
+    63 │ async function goToImplementation() {
+    64 │   var symbol = isSourceViewerVisible() ? wordAtCursor() : null;
+    65 │   var name = symbol ? symbol.name : wordAtDiffCaret();
+    66 │   var loc = symbol || caretSourceLoc();
+    67 │   if (!name || !loc) { showSemanticNavigationFailure('symbol'); return; }
+    68 │   var response = await queryProjectAnalysis('implementation', name, loc);
+    69 │   var items = response && response.locations || [];
+    70 │   if (items.length === 1) { openSourceAt(items[0].path, items[0].lineIndex, items[0].column); return; }
+    71 │   openAnalysisUsages(name, items, response, 'implementation');
+    72 │ }
+    73 │ function queryProjectAnalysis(kind, symbol, loc, extra) {
+    74 │   if (!window.kakapoAnalysis || typeof window.kakapoAnalysis.query !== 'function') return Promise.resolve(null);
+    75 │   var request = Object.assign({
+    76 │     kind: kind,
+    77 │     symbol: symbol || undefined,
+    78 │     path: loc && loc.path,
+    79 │     line: loc && loc.lineIndex,
+    80 │     column: loc && loc.column,
+    81 │   }, extra || {});
+    82 │   return Promise.resolve(window.kakapoAnalysis.query(request)).then(function (response) {
+    83 │     if (typeof analysisGenerationIsCurrent === 'function' && !analysisGenerationIsCurrent(response)) return null;
+    84 │     return response;
+    85 │   }).catch(function () { return null; });
+    86 │ }
+    87 │ // Where the caret sits, mapped to a source (path, lineIndex). Both diff panes carry their own real line
+    88 │ // number; callers that need the token itself use symbolAtDiffCaret so the old side can query by name too.
+    89 │ function caretSourceLoc() {
+    90 │   if (isSourceViewerVisible() && viewerCursor) return { path: viewerCursor.path, lineIndex: viewerCursor.lineIndex, column: viewerCursor.column };
+    91 │   if (isDiffViewVisible() && diffCursor) {
+    92 │     var wrap = diffWrapperByPath(diffCursor.path);
+    93 │     var row = wrap ? diffRowAt(wrap, diffCursor.side, diffCursor.rowIndex) : null;
+    94 │     var ln = row ? diffLineNumber(row) : null;
+    95 │     if (ln != null) return { path: diffCursor.path, lineIndex: ln - 1, column: diffCursor.column, side: diffCursor.side };
+    96 │   }
+    97 │   return null;
+    98 │ }
+    99 │ // All word-boundary occurrences of name across embedded files, excluding the declaration line itself.
+   100 │ function findUsages(name, defPath, defLine) {
+   101 │   var re;
+   102 │   try { re = new RegExp('(^|[^A-Za-z0-9_$])' + escapeRegExp(name) + '(?![A-Za-z0-9_$])'); } catch (e) { return []; }
+   103 │   var out = [];
+   104 │   for (var fi = 0; fi < sourceFiles.length; fi++) {
+   105 │     var f = sourceFiles[fi];
+   106 │     if (!f.embedded || (typeof semanticDocumentPath === 'function' && semanticDocumentPath(f.path))) continue;
+   107 │     var lines = String(f.content).split(/\r?\n/);
+   108 │     for (var li = 0; li < lines.length; li++) {
+   109 │       if (f.path === defPath && li === defLine) continue;
+   110 │       if (typeof semanticCommentOnlyLine === 'function' && semanticCommentOnlyLine(lines[li])) continue;
+   111 │       var m = re.exec(lines[li]);
+   112 │       if (m) {
+   113 │         out.push({ path: f.path, lineIndex: li, column: m.index + (m[1] ? m[1].length : 0), text: lines[li] });
+   114 │         if (out.length >= 500) return out;
+   115 │       }
+   116 │     }
+   117 │   }
+   118 │   return out;
+   119 │ }
+   120 │ function openUsages(name, def) {
+   121 │   var items = findUsages(name, def.path, def.lineIndex);
+   122 │   if (items.length === 1) { openSourceAt(items[0].path, items[0].lineIndex, items[0].column); return; }
+   123 │   if (!items.length) { showSemanticNavigationFailure('references', name); return; }
+   124 │   usageItems = items;
+   125 │   usageActive = 0;
+   126 │   showUsages(name, items.length);
+   127 │ }
+   128 │ function openAnalysisUsages(name, locations, response, kind) {
+   129 │   if (typeof semanticNavigationLocations === 'function') locations = semanticNavigationLocations(locations);
+   130 │   if (!(locations || []).length) { showSemanticNavigationFailure(kind || 'references', name); return; }
+   131 │   if (locations.length > 1 && typeof openSemanticPeek === 'function') {
+   132 │     openSemanticPeek(name, locations, response, kind || 'references');
+   133 │     return;
+   134 │   }
+   135 │   openAnalysisUsagesFallback(name, locations, kind || 'references');
+   136 │ }
+   137 │ function showUsages(name, count) {
+   138 │   var box = document.getElementById('usages');
+   139 │   var title = document.getElementById('usages-title');
+   140 │   if (!box) return;
+   141 │   if (title) title.textContent = count + ' usage' + (count === 1 ? '' : 's') + ' of ' + name;
+   142 │   renderUsages();
+   143 │   box.classList.remove('hidden');
+   144 │   positionUsagesAtCaret();
+   145 │ }
+   146 │ // Anchor the usages popup just below (or above, if cramped) the live caret — source OR diff both render a
+   147 │ // `.code-cursor` span. No caret on screen → leave the centered overlay fallback in place.
+   148 │ function positionUsagesAtCaret() {
+   149 │   var box = document.getElementById('usages');
+   150 │   if (!box) return;
+   151 │   var panel = box.querySelector('.quick-open-panel');
+   152 │   if (!panel) return;
+   153 │   resetUsagesAnchor(box, panel); // measure from a clean slate
+   154 │   var caret = document.querySelector('#source-body .code-cursor') || document.querySelector('#diff2html-container .code-cursor');
+   155 │   if (!caret) return;
+   156 │   var rect = caret.getBoundingClientRect();
+   157 │   if (!rect.height && !rect.width && !rect.top) return; // detached / off-layout
+   158 │   var vw = window.innerWidth, vh = window.innerHeight, gap = 6, margin = 8;
+   159 │   var pw = Math.min(560, vw - margin * 2);
+   160 │   var left = Math.min(Math.max(margin, rect.left), vw - pw - margin);
+   161 │   box.classList.add('anchored');
+   162 │   panel.style.width = pw + 'px';
+   163 │   panel.style.left = left + 'px';
+   164 │   var spaceBelow = vh - rect.bottom - gap - margin;
+   165 │   var spaceAbove = rect.top - gap - margin;
+   166 │   if (spaceBelow >= 200 || spaceBelow >= spaceAbove) {
+   167 │     panel.style.top = (rect.bottom + gap) + 'px';
+   168 │     panel.style.maxHeight = Math.max(120, spaceBelow) + 'px';
+   169 │   } else {
+   170 │     panel.style.bottom = (vh - rect.top + gap) + 'px';
+   171 │     panel.style.maxHeight = Math.max(120, spaceAbove) + 'px';
+   172 │   }
+   173 │ }
+   174 │ function resetUsagesAnchor(box, panel) {
+   175 │   box.classList.remove('anchored');
+   176 │   panel.style.left = panel.style.top = panel.style.bottom = panel.style.width = panel.style.maxHeight = '';
+   177 │ }
+   178 │ function renderUsages() {
+   179 │   var results = document.getElementById('usages-results');
+   180 │   if (!results) return;
+   181 │   if (!usageItems.length) { results.innerHTML = '<div class="quick-open-empty">No usages found.</div>'; return; }
+   182 │   results.innerHTML = usageItems.map(function (item, index) {
+   183 │     var fname = item.path.split('/').pop();
+   184 │     var isTest = item.isTest || (typeof semanticTestPath === 'function' && semanticTestPath(item.path));
+   185 │     return '<button type="button" class="quick-open-item usage-item' + (isTest ? ' is-test' : '') + (index === usageActive ? ' active' : '') + '" data-index="' + index + '" title="' + escapeHtml(item.path + ':' + (item.lineIndex + 1)) + '">'
+   186 │       + '<span class="usage-loc">' + escapeHtml(fname) + ':' + (item.lineIndex + 1) + '</span>'
+   187 │       + '<span class="usage-code">' + escapeHtml(item.text.replace(/^\s+/, '').slice(0, 160)) + '</span>'
+   188 │       + '</button>';
+   189 │   }).join('');
+   190 │   updateUsageActive();
+   191 │ }
+   192 │ function updateUsageActive() {
+   193 │   var results = document.getElementById('usages-results');
+   194 │   if (!results) return;
+   195 │   var items = results.querySelectorAll('.usage-item');
+   196 │   for (var i = 0; i < items.length; i++) {
+   197 │     var on = i === usageActive;
+   198 │     items[i].classList.toggle('active', on);
+   199 │     if (on && items[i].scrollIntoView) items[i].scrollIntoView({ block: 'nearest' });
+   200 │   }
+   201 │ }
+   202 │ function handleUsagesKey(event) {
+   203 │   if (event.key === 'Escape') { event.preventDefault(); closeUsages(); return true; }
+   204 │   if (event.key === 'ArrowDown') { event.preventDefault(); usageActive = Math.min(usageActive + 1, usageItems.length - 1); updateUsageActive(); return true; }
+   205 │   if (event.key === 'ArrowUp') { event.preventDefault(); usageActive = Math.max(usageActive - 1, 0); updateUsageActive(); return true; }
+   206 │   if (event.key === 'Enter') { event.preventDefault(); openUsageItem(usageItems[usageActive]); return true; }
+   207 │   return false;
+   208 │ }
+   209 │ function openUsageItem(item) {
+   210 │   if (!item) return;
+   211 │   closeUsages();
+   212 │   openSourceAt(item.path, item.lineIndex, item.column);
+   213 │ }
+   214 │ function closeUsages() {
+   215 │   var box = document.getElementById('usages');
+   216 │   if (!box) return;
+   217 │   box.classList.add('hidden');
+   218 │   var panel = box.querySelector('.quick-open-panel');
+   219 │   if (panel) resetUsagesAnchor(box, panel); // clear inline anchoring so the next open re-measures cleanly
+   220 │ }
+   221 │ 
+   222 │ function wordAtDiffCaret() {
+   223 │   var symbol = symbolAtDiffCaret();
+   224 │   return symbol ? symbol.name : null;
+   225 │ }
+   226 │ // Resolve the token and its real source coordinates from whichever diff pane owns the caret. The old/base
+   227 │ // side is intentionally supported too: the analyzer receives the explicit token, so its index fallback can
+   228 │ // still resolve a definition when that exact baseline line no longer exists in the working tree.
+   229 │ function symbolAtDiffCaret() {
+   230 │   if (!diffCursor) return null;
+   231 │   var wrapper = diffWrapperByPath(diffCursor.path);
+   232 │   if (!wrapper) return null;
+   233 │   var row = diffRowAt(wrapper, diffCursor.side, diffCursor.rowIndex);
+   234 │   var line = diffLineNumber(row);
+   235 │   if (line == null) return null;
+   236 │   var text = diffLineText(row);
+   237 │   var column = Math.max(0, Math.min(diffCursor.column, text.length));
+   238 │   var identifier = /[A-Za-z_$][A-Za-z0-9_$]*/g;
+   239 │   var match = null;
+   240 │   while ((match = identifier.exec(text))) {
+   241 │     if (column >= match.index && column <= match.index + match[0].length) {
+   242 │       return {
+   243 │         name: match[0],
+   244 │         path: diffCursor.path,
+   245 │         lineIndex: line - 1,
+   246 │         column: match.index,
+   247 │         side: diffCursor.side,
+   248 │       };
+   249 │     }
+   250 │   }
+   251 │   return null;
+   252 │ }
+   253 │ function goToSymbolFromDiff() {
+   254 │   var symbol = symbolAtDiffCaret();
+   255 │   if (!symbol) { showSemanticNavigationFailure('symbol'); return; }
+   256 │   goToDefOrUsages(symbol.name, symbol);
+   257 │ }
+   258 │ function findSymbolDefinition(name) {
+   259 │   const matchers = definitionMatchers(name);
+   260 │   const currentPath = viewerCursor?.path || '';
+   261 │   const orderedFiles = [
+   262 │     ...sourceFiles.filter((file) => file.path === currentPath),
+   263 │     ...sourceFiles.filter((file) => file.path !== currentPath),
+   264 │   ].filter((file) => file.embedded && !(typeof semanticDocumentPath === 'function' && semanticDocumentPath(file.path)));
+   265 │ 
+   266 │   for (const file of orderedFiles) {
+   267 │     const lines = file.content.split(/\r?\n/);
+   268 │     for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
+   269 │       const line = lines[lineIndex];
+   270 │       if (typeof semanticCommentOnlyLine === 'function' && semanticCommentOnlyLine(line)) continue;
+   271 │       if (matchers.some((matcher) => matcher.test(line))) {
+   272 │         return { path: file.path, lineIndex, column: Math.max(0, line.indexOf(name)) };
+   273 │       }
+   274 │     }
+   275 │   }
+   276 │   return null;
+   277 │ }
+   278 │ 
+   279 │ function definitionMatchers(name) {
+   280 │   const escaped = escapeRegExp(name);
+   281 │   const mod = '(?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|enum|annotation|static|export|default|expect|actual|value)\\s+)*';
+   282 │   const funMod = '(?:(?:public|private|protected|internal|abstract|final|open|override|suspend|inline|operator|static|async)\\s+)*';
+   283 │   return [
+   284 │     new RegExp('^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\s+' + escaped + '\\b'),
+   285 │     new RegExp('^\\s*' + mod + '(?:class|interface|object|enum|trait|struct)\\s+' + escaped + '\\b'),
+   286 │     new RegExp('^\\s*(?:export\\s+)?(?:interface|type|enum)\\s+' + escaped + '\\b'),
+   287 │     new RegExp('^\\s*(?:export\\s+)?(?:const|let|var|val)\\s+' + escaped + '\\b'),
+   288 │     new RegExp('^\\s*' + funMod + '(?:fun|def|fn|func)\\s+' + escaped + '\\b'),
+   289 │     new RegExp('^\\s*' + funMod + escaped + '\\s*\\([^)]*\\)\\s*(?::\\s*[^=]+)?\\s*(?:\\{|=>)'),
+   290 │     new RegExp('^\\s*' + escaped + '\\s*[:=]\\s*(?:async\\s*)?(?:function\\b|\\([^)]*\\)\\s*=>)'),
+   291 │   ];
+   292 │ }
+   293 │ 
+   294 │ function escapeRegExp(value) {
+   295 │   return String(value).replace(/[|\\{}()[\]^$+*?.]/g, '\\$&');
+   296 │ }
```
