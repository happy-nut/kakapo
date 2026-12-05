# What kakapo shows for this change

Comparing: HEAD→Working tree

## Changed files, as the window lists them

- viewer.css+234−10
- 13-goto.js+257−10

## Where the window says to start reading (⌘5)

 1. src/viewer.css
    no changed test names this file · 1 line removed with nothing put back
 2. src/viewer/13-goto.js — buildBlameAgeBuckets
    buildBlameAgeBuckets: all 2 callers changed with it · no changed test names this file

## The diff, as the window paints it — first 150 changed lines in the order above

A reader's half hour covers about 150 changed lines, and this change has 504.
What follows is the first 150 of them, taken in the order the ⌘5 section lists the files.
1 file(s) in the list above are not shown at all: your budget ran out before them.

### src/viewer.css

The window has more of this file below; your budget ran out here.

```
        │ 
     10 │   --add: #16351f;
     11 │   --del: #3f1d1d;
     12 │   --add-strong: #1f5b34;
     13 │   --del-strong: #6e2c2c;
     14 │   --diff-modified: #2d4a63;
     15 │   --diff-modified-strong: #3d6687;
     16 │   --diff-added: #193d29;
     17 │   --diff-added-strong: #28613e;
     18 │   --diff-deleted: #35383b;
     19 │   --diff-deleted-strong: #4b4f53;
     20 │   --active: #58a6ff;
     21 │   --active-strong: #79b8ff;
+    22 │   --diag-error: #f47067;
+    23 │   --diag-warning: #e0a326;
     24 │   --sidebar: #15191f;
     25 │   --elevated: #1d232c;
     26 │   --shadow: rgba(0, 0, 0, 0.52);
     27 │   /* UI chrome is deliberately clearer than the quiet code canvas below. */
     28 │   --chrome-bg: #1c1d1f;
     29 │   --chrome-panel: #232426;
     30 │   --chrome-elevated: #2b2c2f;
     31 │   --chrome-text: #f1f1f2;
     32 │   --chrome-muted: #b9bbc0;
     33 │   --chrome-border: #494b50;
     34 │   --chrome-line: #34363a;
     35 │   --chrome-selected: #3a3c40;
        │ 
     76 │   --del: #ffebe9;
     77 │   --add-strong: #abf2bc;
     78 │   --del-strong: #ffc1bc;
     79 │   --diff-modified: #d8e9f8;
     80 │   --diff-modified-strong: #b6d7f2;
     81 │   --diff-added: #ddf4e4;
     82 │   --diff-added-strong: #afe2bd;
     83 │   --diff-deleted: #e6e8ea;
     84 │   --diff-deleted-strong: #cfd3d7;
     85 │   --active: #0969da;
     86 │   --sidebar: #f0f2f5;
     87 │   --active-strong: #0557b8;
+    88 │   --diag-error: #cf222e;
+    89 │   --diag-warning: #9a6700;
     90 │   --elevated: #ffffff;
     91 │   --shadow: rgba(31, 35, 40, 0.18);
     92 │   --chrome-bg: #f0f0f1;
     93 │   --chrome-panel: #ffffff;
     94 │   --chrome-elevated: #f7f7f8;
     95 │   --chrome-text: #202124;
     96 │   --chrome-muted: #62646a;
     97 │   --chrome-border: #bcbec2;
     98 │   --chrome-line: #dedfe1;
     99 │   --chrome-selected: #e3e4e6;
    100 │   --chrome-selected-text: #17181a;
    101 │   --chrome-vcs-new: #b42318;
        │ 
    726 │ .d2h-file-side-diff:first-child .mc-diff-gutter-layer { left: calc(100cqw - 52px); }
    727 │ .mc-diff-gutter-number {
    728 │   position: absolute;
    729 │   left: 0;
    730 │   right: 0;
    731 │   box-sizing: border-box;
    732 │   overflow: hidden;
    733 │   color: var(--muted);
    734 │   white-space: nowrap;
    735 │ }
    736 │ .d2h-file-side-diff:first-child .mc-diff-gutter-number { padding: 0 8px 0 3px; text-align: right; }
    737 │ .d2h-file-side-diff:last-of-type .mc-diff-gutter-number { padding: 0 3px 0 8px; text-align: left; }
+   738 │ .mc-diff-blame-visible .mc-diff-gutter-layer,
+   739 │ .mc-diff-blame-loading .mc-diff-gutter-layer {
+   740 │   width: 164px;
+   741 │   min-width: 164px;
+   742 │   pointer-events: auto;
+   743 │ }
+   744 │ .mc-diff-blame-visible .d2h-file-side-diff:first-child .mc-diff-gutter-layer,
+   745 │ .mc-diff-blame-loading .d2h-file-side-diff:first-child .mc-diff-gutter-layer { left: calc(100cqw - 164px); }
+   746 │ .mc-diff-blame-visible .d2h-code-side-linenumber,
+   747 │ .mc-diff-blame-loading .d2h-code-side-linenumber {
+   748 │   width: 164px;
+   749 │   min-width: 164px;
+   750 │   max-width: 164px;
+   751 │ }
+   752 │ .mc-diff-blame-visible .mc-diff-gutter-number,
+   753 │ .mc-diff-blame-loading .mc-diff-gutter-number {
+   754 │   display: grid;
+   755 │   align-items: baseline;
+   756 │   /* Keep blame visually distinct from the intrinsic-width line number without moving the code edge. */
+   757 │   gap: 6px;
+   758 │   padding: 0;
+   759 │   text-align: left;
+   760 │ }
+   761 │ .mc-diff-blame-visible .d2h-file-side-diff:first-child .mc-diff-gutter-number,
+   762 │ .mc-diff-blame-loading .d2h-file-side-diff:first-child .mc-diff-gutter-number {
+   763 │   grid-template-columns: max-content minmax(0, 1fr);
+   764 │ }
+   765 │ .mc-diff-blame-visible .d2h-file-side-diff:last-of-type .mc-diff-gutter-number,
+   766 │ .mc-diff-blame-loading .d2h-file-side-diff:last-of-type .mc-diff-gutter-number {
+   767 │   grid-template-columns: minmax(0, 1fr) max-content;
+   768 │ }
+   769 │ .mc-diff-line-number {
+   770 │   display: block;
+   771 │   min-width: 3ch;
+   772 │   color: inherit;
+   773 │   font-size: 12px;
+   774 │ }
+   775 │ .mc-diff-blame-visible .d2h-file-side-diff:first-child .mc-diff-line-number,
+   776 │ .mc-diff-blame-loading .d2h-file-side-diff:first-child .mc-diff-line-number {
+   777 │   padding-left: 8px;
+   778 │   text-align: left;
+   779 │ }
+   780 │ .mc-diff-blame-visible .d2h-file-side-diff:last-of-type .mc-diff-line-number,
+   781 │ .mc-diff-blame-loading .d2h-file-side-diff:last-of-type .mc-diff-line-number {
+   782 │   padding-right: 8px;
+   783 │   text-align: right;
+   784 │ }
+   785 │ .mc-diff-blame-entry {
+   786 │   min-width: 0;
+   787 │   display: grid;
+   788 │   grid-template-columns: 64px minmax(0, 1fr);
+   789 │   align-items: baseline;
+   790 │   gap: 4px;
+   791 │   margin: 0;
+   792 │   padding: 0;
+   793 │   border: 0;
+   794 │   border-radius: 0;
+   795 │   overflow: hidden;
+   796 │   background: transparent;
+   797 │   color: var(--muted);
+   798 │   font: 10px/1.55 Monaco, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
+   799 │   text-align: left;
+   800 │   cursor: pointer;
+   801 │ }
+   802 │ .mc-diff-blame-entry:hover,
+   803 │ .mc-diff-blame-entry:focus-visible {
+   804 │   color: var(--text);
+   805 │   background: color-mix(in srgb, var(--text) 7%, transparent);
+   806 │   outline: none;
+   807 │ }
+   808 │ .mc-diff-blame-entry.mc-diff-blame-empty,
+   809 │ .mc-diff-blame-entry.mc-diff-blame-uncommitted { cursor: default; }
+   810 │ .mc-diff-blame-date { color: color-mix(in srgb, var(--muted) 88%, transparent); }
+   811 │ .mc-diff-blame-author { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: inherit; }
    812 │ .mc-diff-gutter-number.mc-active-hunk,
    813 │ .mc-diff-gutter-number.diff-active-row,
    814 │ .mc-diff-gutter-number.mc-row-selected { color: var(--text); }
    815 │ .d2h-diff-table {
    816 │   width: max-content;
    817 │   min-width: 100%;
    818 │   table-layout: auto;
    819 │   border-spacing: 0;
    820 │   font: 12px Monaco, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    821 │ }
    822 │ .d2h-diff-table td { line-height: 1.55; }
    823 │ .d2h-code-side-linenumber, .d2h-code-linenumber {
        │ 
   1030 │    A narrow SVG overlay connects the measured old/new source extents with cubic curves. It sits above the
   1031 │    gutter backgrounds (so the shape is continuous) while its translucent fill keeps line numbers legible. */
   1032 │ .mc-diff-connectors {
   1033 │   position: absolute; top: 0; bottom: 0; left: 50%; z-index: 4;
   1034 │   width: 104px; height: 100%; overflow: visible; pointer-events: none;
   1035 │   transform: translateX(-50%);
   1036 │   shape-rendering: geometricPrecision;
   1037 │ }
   1038 │ .mc-diff-connector { stroke: none; }
   1039 │ .mc-diff-connector-modified { fill: color-mix(in srgb, var(--diff-modified) 76%, transparent); }
   1040 │ .mc-diff-connector-added { fill: color-mix(in srgb, var(--diff-added) 78%, transparent); }
   1041 │ .mc-diff-connector-deleted { fill: color-mix(in srgb, var(--diff-deleted) 82%, transparent); }
+  1042 │ .mc-diff-blame-visible .mc-diff-connectors,
+  1043 │ .mc-diff-blame-loading .mc-diff-connectors { display: none; }
   1044 │ .d2h-diff-table tr.mc-diff-modified .d2h-code-line-ctn ins,
   1045 │ .d2h-diff-table tr.mc-diff-modified .d2h-code-line-ctn del { background-color: var(--diff-modified-strong); }
   1046 │ .d2h-diff-table tr.mc-diff-deleted .d2h-code-line-ctn del { background-color: var(--diff-deleted-strong); }
   1047 │ .d2h-diff-table tr.mc-diff-added .d2h-code-line-ctn ins { background-color: var(--diff-added-strong); }
   1048 │ .d2h-diff-table tr.mc-diff-change > td { border-color: transparent; }
   1049 │ .d2h-file-side-diff:first-child tr.mc-active-hunk > td.d2h-code-side-linenumber {
   1050 │   color: var(--text);
   1051 │ }
   1052 │ .d2h-file-side-diff:last-of-type tr.mc-active-hunk > td.d2h-code-side-linenumber {
   1053 │   color: var(--text);
   1054 │ }
   1055 │ .d2h-diff-table tr.hunk, .d2h-diff-table tr.hunk-peer, .d2h-diff-table tr.history-hunk, .d2h-diff-table tr.history-hunk-peer { scroll-margin-top: 76px; }
        │ 
   1199 │   cursor: pointer;
   1200 │ }
   1201 │ .file-find-button:hover { color: var(--text); background: var(--line); }
   1202 │ .file-find-button:focus-visible { outline: 1px solid var(--active); outline-offset: -1px; }
   1203 │ .file-find-button:disabled { opacity: .32; cursor: default; background: transparent; }
   1204 │ .file-find-close { font-size: 18px; }
   1205 │ .file-find-row-match > td,
   1206 │ .source-row.file-find-row-match > td { background-image: linear-gradient(color-mix(in srgb, #d6a84b 12%, transparent), color-mix(in srgb, #d6a84b 12%, transparent)); }
   1207 │ .file-find-row-active > td,
   1208 │ .source-row.file-find-row-active > td { background-image: linear-gradient(color-mix(in srgb, #d6a84b 25%, transparent), color-mix(in srgb, #d6a84b 25%, transparent)); }
   1209 │ ::highlight(kakapo-file-find) { background: color-mix(in srgb, #d6a84b 38%, transparent); color: inherit; }
   1210 │ ::highlight(kakapo-file-find-active) { background: color-mix(in srgb, #e2a93b 68%, transparent); color: inherit; }
+  1211 │ /* Language-server diagnostics: a wavy underline on the exact problem span (CSS Custom Highlight API, so no DOM
+  1212 │    is mutated — same technique as find-in-file above) plus a gutter dot. Error = red, warning = amber. F2 /
+  1213 │    Shift+F2 step between them within the file; hovering the line shows the message via the cell title. */
+  1214 │ ::highlight(kakapo-diag-error) {
+  1215 │   text-decoration-line: underline;
+  1216 │   text-decoration-style: wavy;
+  1217 │   text-decoration-color: var(--diag-error);
+  1218 │   text-decoration-skip-ink: none;
+  1219 │ }
+  1220 │ ::highlight(kakapo-diag-warning) {
+  1221 │   text-decoration-line: underline;
+  1222 │   text-decoration-style: wavy;
+  1223 │   text-decoration-color: var(--diag-warning);
+  1224 │   text-decoration-skip-ink: none;
+  1225 │ }
+  1226 │ .source-row.has-diagnostic > .num { position: relative; }
+  1227 │ .source-row.has-diagnostic > .num::before {
+  1228 │   content: '';
+  1229 │   position: absolute;
+  1230 │   left: 3px;
+  1231 │   top: 50%;
+  1232 │   transform: translateY(-50%);
+  1233 │   width: 5px;
+  1234 │   height: 5px;
+  1235 │   border-radius: 50%;
+  1236 │ }
+  1237 │ .source-row.diag-error > .num::before { background: var(--diag-error); }
+  1238 │ .source-row.diag-warning > .num::before { background: var(--diag-warning); }
+  1239 │ /* Dwell tooltip shown ~1s after the pointer rests on a problem line. Fixed-positioned near the cursor. */
+  1240 │ .diag-tooltip {
+  1241 │   position: fixed;
+  1242 │   z-index: 2147483000;
+  1243 │   max-width: 460px;
+  1244 │   padding: 6px 9px;
+  1245 │   font-size: 12px;
+  1246 │   line-height: 1.45;
+  1247 │   color: var(--text);
+  1248 │   background: var(--elevated);
+  1249 │   border: 1px solid var(--border);
+  1250 │   border-radius: 6px;
+  1251 │   box-shadow: 0 6px 22px var(--shadow);
+  1252 │   white-space: pre-wrap;
+  1253 │   overflow-wrap: anywhere;
+  1254 │   pointer-events: none;
+  1255 │ }
   1256 │ /* Pin the diff's horizontal scrollbar to the viewport bottom instead of letting it float
   1257 │    mid-screen when a file's diff is short: fill the content column vertically so the last
   1258 │    file's diff body extends all the way down. */
   1259 │ #diff-view:not(.hidden) { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
   1260 │ #diff-view .diff2html-container { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; overflow: auto; }
   1261 │ /* Source view mirrors the diff view: fill the content column so the source-body (its last child, after
   1262 │    the tabs + toolbar) reaches the bottom even for short files, instead of floating at the top. */
   1263 │ #source-viewer:not(.hidden) { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
   1264 │ .diff2html-container .d2h-wrapper { flex: 1 1 auto; display: flex; flex-direction: column; }
   1265 │ /* (removed last-file flex-fill) It forced the wrapper to the container height + overflow:hidden, which
   1266 │    froze the diff's vertical scroll — and froze the absolute line numbers at "1". The diff column now
   1267 │    scrolls naturally inside .diff2html-container. */
        │ 
   1339 │ .source-file-meta #source-meta {
   1340 │   overflow: hidden;
   1341 │   text-overflow: ellipsis;
   1342 │   white-space: nowrap;
   1343 │ }
   1344 │ /* Files-mode tabs: one row of tabs above the source toolbar (open files, click to switch, × to close). */
   1345 │ .source-tabs {
   1346 │   display: flex;
   1347 │   /* NEVER shrink: #source-viewer is a flex column whose source-body holds a tall (min-content) code
   1348 │      table, so a shrinkable header row got crushed (the bar collapsed to ~7px and clipped the tabs in
   1349 │      half). flex:none keeps the bar at its natural height; the body absorbs the overflow and scrolls. */
   1350 │   flex: none;
~  1351 │   overflow: hidden;
   1352 │   gap: 1px;
   1353 │   /* Breathing room from the window's top edge so the first row of tabs isn't flush against it. */
   1354 │   margin: 6px 8px 6px;
   1355 │   background: var(--sidebar);
   1356 │   border: 1px solid var(--border);
   1357 │   border-radius: 0;
-  1233 │   scrollbar-width: thin;
   1358 │ }
   1359 │ .source-tab {
   1360 │   display: inline-flex;
   1361 │   align-items: center;
   1362 │   gap: 6px;
   1363 │   flex: 0 0 auto;
   1364 │   max-width: 220px;
   1365 │   padding: 6px 8px 6px 12px;
   1366 │   border-right: 1px solid var(--border);
   1367 │   background: var(--panel);
   1368 │   color: var(--muted);
   1369 │   font-size: 12px;
   1370 │   cursor: pointer;
   1371 │   white-space: nowrap;
   1372 │ }
   1373 │ .source-tab:first-child { border-top-left-radius: 0; border-bottom-left-radius: 0; }
   1374 │ .source-tab:hover { color: var(--text); }
   1375 │ .source-tab.active { color: var(--text); background: var(--bg); box-shadow: inset 0 -2px 0 var(--active); }
   1376 │ .source-tab-name { overflow: hidden; text-overflow: ellipsis; }
   1377 │ .source-tab-close {
   1378 │   flex: none; border: 0; background: transparent; color: var(--muted);
   1379 │   font-size: 14px; line-height: 1; padding: 0 3px; cursor: pointer; border-radius: 0;
   1380 │ }
   1381 │ .source-tab-close:hover { background: var(--line); color: var(--text); }
+  1382 │ .source-tab.source-tab-overflowed { display: none; }
+  1383 │ .source-tab-overflow {
+  1384 │   flex: 0 0 44px;
+  1385 │   width: 44px;
+  1386 │   height: 30px;
+  1387 │   align-self: flex-end;
+  1388 │   padding: 0;
+  1389 │   border: 1px solid transparent;
+  1390 │   border-bottom: 0;
+  1391 │   border-radius: var(--ui-radius-md) var(--ui-radius-md) 0 0;
+  1392 │   background: var(--chrome-panel);
+  1393 │   color: var(--chrome-text);
+  1394 │   font: 600 12px Monaco, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
+  1395 │   cursor: pointer;
+  1396 │ }
+  1397 │ .source-tab-overflow:hover,
+  1398 │ .source-tab-overflow:focus-visible {
+  1399 │   background: var(--chrome-elevated);
+  1400 │   border-color: var(--chrome-border);
+  1401 │   outline: none;
+  1402 │ }
+  1403 │ .source-tab-overflow-menu {
+  1404 │   min-width: min(280px, calc(100vw - 16px));
```
