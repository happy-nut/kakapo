# src/viewer.css

3061 lines — +234 −10.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
      1 │ 
      2 │ :root {
      3 │   color-scheme: dark;
      4 │   --bg: #101318;
      5 │   --panel: #171b21;
      6 │   --text: #d8e0eb;
      7 │   --muted: #94a0af;
      8 │   --border: #303844;
      9 │   --line: #222832;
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
        ⋯ 52 unchanged lines folded ⋯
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
        ⋯ 636 unchanged lines folded ⋯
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
        ⋯ 218 unchanged lines folded ⋯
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
        ⋯ 155 unchanged lines folded ⋯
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
        ⋯ 83 unchanged lines folded ⋯
   1345 │ .source-tabs {
   1346 │   display: flex;
   1347 │   /* NEVER shrink: #source-viewer is a flex column whose source-body holds a tall (min-content) code
   1348 │      table, so a shrinkable header row got crushed (the bar collapsed to ~7px and clipped the tabs in
   1349 │      half). flex:none keeps the bar at its natural height; the body absorbs the overflow and scrolls. */
   1350 │   flex: none;
-       │   overflow-x: auto;
+  1351 │   overflow: hidden;
   1352 │   gap: 1px;
   1353 │   /* Breathing room from the window's top edge so the first row of tabs isn't flush against it. */
   1354 │   margin: 6px 8px 6px;
   1355 │   background: var(--sidebar);
   1356 │   border: 1px solid var(--border);
   1357 │   border-radius: 0;
-       │   scrollbar-width: thin;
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
+  1405 │   max-width: min(520px, calc(100vw - 16px));
+  1406 │   max-height: min(60vh, 480px);
+  1407 │   overflow-y: auto;
+  1408 │ }
+  1409 │ .source-tab-overflow-menu .mc-dropdown-item { overflow: hidden; text-overflow: ellipsis; }
   1410 │ /* Scrolloff for the sidebar tree only. NOTE: this is deliberately NOT on the source-body or the diff
   1411 │    container. Chromium insets the text-selection autoscroll region by scroll-padding, so a 35vh inset made
   1412 │    a drag-select rocket-scroll the moment the pointer left the middle band (runaway scroll + the selection
   1413 │    flying to the file end). Those two panes get their caret/F7 scroll-off from manual scrollTop math
   1414 │    (scheduleSourceReveal / scrolloffReveal), so they don't need — and must not have — scroll-padding. */
   1415 │ .sidebar-scroll { scroll-padding-block: 35vh; }
        ⋯ 190 unchanged lines folded ⋯
   1606 │ .source-table .num {
   1607 │   white-space: nowrap;
   1608 │   overflow-wrap: normal;
   1609 │   word-break: normal;
   1610 │   overflow: hidden;
   1611 │ }
+  1612 │ /* File blame is an editor-gutter mode, not a second panel. Attribution grows to the left of the original
+  1613 │    number column, so the number-to-code spacing never changes: date | author | line | code. */
+  1614 │ .source-body.source-blame-visible,
+  1615 │ .source-body.source-blame-loading { --source-gutter-width: clamp(164px, 16vw, 188px); }
+  1616 │ .source-body.source-blame-visible .source-table .num {
+  1617 │   display: grid;
+  1618 │   grid-template-columns: minmax(0, 1fr) auto;
+  1619 │   align-items: baseline;
+  1620 │   /* Attribution grows leftward; this gap separates it from the number while code spacing stays fixed. */
+  1621 │   gap: 6px;
+  1622 │   padding: 2px 6px 2px 4px;
+  1623 │   text-align: left;
+  1624 │   font-variant-numeric: tabular-nums;
+  1625 │ }
+  1626 │ .source-line-number { display: block; min-width: 3ch; padding-left: 0; text-align: right; color: var(--muted); }
+  1627 │ .source-blame-entry {
+  1628 │   min-width: 0;
+  1629 │   display: grid;
+  1630 │   grid-template-columns: 64px minmax(0, 1fr);
+  1631 │   align-items: baseline;
+  1632 │   gap: 4px;
+  1633 │   margin: 0;
+  1634 │   padding: 0;
+  1635 │   border: 0;
+  1636 │   border-radius: 0;
+  1637 │   background: transparent;
+  1638 │   color: var(--muted);
+  1639 │   font: 10.5px/1.45 Monaco, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
+  1640 │   text-align: left;
+  1641 │   cursor: pointer;
+  1642 │   overflow: hidden;
+  1643 │ }
+  1644 │ .source-blame-entry:hover,
+  1645 │ .source-blame-entry:focus-visible {
+  1646 │   color: var(--text);
+  1647 │   background: color-mix(in srgb, var(--text) 7%, transparent);
+  1648 │   outline: none;
+  1649 │ }
+  1650 │ .source-blame-entry.source-blame-empty,
+  1651 │ .source-blame-entry.source-blame-uncommitted { cursor: default; }
+  1652 │ .source-blame-date { color: color-mix(in srgb, var(--muted) 88%, transparent); }
+  1653 │ .source-blame-author { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: inherit; }
+  1654 │ /* IntelliJ-style age coloring: newest attribution is the clearest green, then cools and desaturates as
+  1655 │    commits get older. Buckets are normalized per open file, so the distinction remains useful in any repo. */
+  1656 │ .source-blame-entry.mc-blame-age-0,
+  1657 │ .mc-diff-blame-entry.mc-blame-age-0 { background: color-mix(in srgb, #4d9a69 24%, transparent); }
+  1658 │ .source-blame-entry.mc-blame-age-1,
+  1659 │ .mc-diff-blame-entry.mc-blame-age-1 { background: color-mix(in srgb, #4d8793 19%, transparent); }
+  1660 │ .source-blame-entry.mc-blame-age-2,
+  1661 │ .mc-diff-blame-entry.mc-blame-age-2 { background: color-mix(in srgb, #687996 15%, transparent); }
+  1662 │ .source-blame-entry.mc-blame-age-3,
+  1663 │ .mc-diff-blame-entry.mc-blame-age-3 { background: color-mix(in srgb, #8b795b 12%, transparent); }
+  1664 │ .source-blame-entry.mc-blame-age-4,
+  1665 │ .mc-diff-blame-entry.mc-blame-age-4 { background: color-mix(in srgb, var(--text) 5%, transparent); }
+  1666 │ .source-blame-entry[class*="mc-blame-age-"]:hover,
+  1667 │ .source-blame-entry[class*="mc-blame-age-"]:focus-visible,
+  1668 │ .mc-diff-blame-entry[class*="mc-blame-age-"]:hover,
+  1669 │ .mc-diff-blame-entry[class*="mc-blame-age-"]:focus-visible {
+  1670 │   background: color-mix(in srgb, var(--active) 20%, var(--panel));
+  1671 │ }
   1672 │ /* Review comments (questions / change-requests) — per-file sidebar count badges (no emoji) */
   1673 │ .change-row { grid-template-columns: auto auto minmax(0, 1fr) auto; }
   1674 │ .source-link { grid-template-columns: auto minmax(0, 1fr) auto; }
   1675 │ .file-link .ftype { width: 15px; height: 15px; flex: none; display: block; }
   1676 │ .source-link.not-embedded { opacity: 0.45; }
   1677 │ .source-link.not-embedded:hover { opacity: 0.72; }
        ⋯ 57 unchanged lines folded ⋯
   1735 │   padding: 2px 8px; border-radius: 0;
   1736 │   color: var(--muted); background: color-mix(in srgb, var(--muted) 16%, transparent);
   1737 │ }
   1738 │ .mc-kind-ic { flex: none; }
   1739 │ .mc-del { margin-left: 0; background: transparent; border: 0; color: var(--muted); cursor: pointer; font-size: 15px; line-height: 1; padding: 1px 5px; border-radius: 0; }
   1740 │ .mc-del:hover { color: var(--del-strong); background: color-mix(in srgb, var(--del-strong) 16%, transparent); }
+  1741 │ /* A comment whose anchored line changed in the latest round: dimmed + struck through, tagged "possibly
+  1742 │    addressed", with a reopen (↺) control. It is held out of the merged prompt until reopened. */
+  1743 │ .mc-card.mc-addressed { opacity: 0.6; }
+  1744 │ .mc-card.mc-addressed .mc-card-body { text-decoration: line-through; text-decoration-color: var(--muted); }
+  1745 │ .mc-addressed-tag { font: 10px Monaco, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--muted); border: 1px solid var(--border); border-radius: 6px; padding: 0 5px; line-height: 15px; white-space: nowrap; }
+  1746 │ .mc-reopen { background: transparent; border: 0; color: var(--muted); cursor: pointer; font-size: 13px; line-height: 1; padding: 1px 5px; border-radius: 0; }
+  1747 │ .mc-reopen:hover { color: var(--active); background: color-mix(in srgb, var(--active) 16%, transparent); }
   1748 │ .mc-card-body { padding: 2px 12px 11px; color: var(--text); white-space: pre-wrap; overflow-wrap: anywhere; }
   1749 │ .mc-input {
   1750 │   display: block; box-sizing: border-box; resize: vertical;
   1751 │   margin: 0 10px 10px; width: calc(100% - 20px); min-height: 60px;
   1752 │   background: var(--bg); color: var(--text);
   1753 │   /* The composer is injected INSIDE #diff2html-container, which sets caret-color: transparent (the file
        ⋯ 239 unchanged lines folded ⋯
   1993 │ .mc-merged-comment-anchor:hover { background: color-mix(in srgb, var(--active) 9%, transparent); }
   1994 │ .mc-merged-comment-anchor.active { background: color-mix(in srgb, var(--active) 17%, transparent); box-shadow: inset 3px 0 var(--active); }
   1995 │ .mc-merged-comment-anchor:focus-visible { outline: 1px solid var(--active); outline-offset: 2px; }
   1996 │ 
   1997 │ /* One worktree-scoped, Notion-style inline Markdown document (Tiptap -> persisted Markdown). */
   1998 │ .mc-memo-body { min-width: 0; min-height: 0; height: 100%; overflow: auto; background: var(--panel); }
-       │ .mc-inline-editor-host { position: relative; width: min(920px, calc(100% - 72px)); min-height: 100%; margin: 0 auto; padding: 38px 0 80px; }
+  1999 │ .mc-inline-editor-host { position: relative; width: min(920px, calc(100% - 48px)); min-height: 100%; margin: 0 auto; padding: 24px 0 64px; }
   2000 │ .mc-inline-editor-host[data-empty="true"]::before {
-       │   content: attr(data-placeholder); position: absolute; top: 38px; left: 0; color: var(--muted);
+  2001 │   content: attr(data-placeholder); position: absolute; top: 24px; left: 0; color: var(--muted);
   2002 │   font: 15px/1.75 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; pointer-events: none;
   2003 │ }
   2004 │ .mc-inline-editor { min-height: calc(90vh - 150px); outline: none; caret-color: var(--text); }
   2005 │ .mc-inline-editor > :first-child { margin-top: 0; }
   2006 │ .mc-memo-save-state { flex: none; min-width: 48px; color: var(--muted); font-size: 10px; text-align: right; font-weight: 500; }
   2007 │ .mc-memo-delete { flex: none; }
   2008 │ .mc-memo-empty { color: var(--muted); font-size: 12px; font-style: italic; }
   2009 │ 
-       │ /* ===== Merged-prompt & memo: a large FLOATING overlay (~90% of the window).
+  2010 │ /* ===== Merged-prompt & memo: a focused FLOATING writing surface.
   2011 │    Cmd/Ctrl+Shift+' maximizes the active panel to full screen. =====
   2012 │    (These used to dock below the editor; they now float so a big writing surface doesn't shrink the diff.) */
   2013 │ .dock-panel {
-       │   position: fixed; inset: 5vh 5vw; z-index: 60; min-height: 0;     /* ~90vw x 90vh, centered */
+  2014 │   position: fixed; top: 5vh; bottom: 5vh; left: 50%;
+  2015 │   width: min(1048px, calc(100vw - 48px)); transform: translateX(-50%);
+  2016 │   z-index: 60; min-height: 0;
   2017 │   display: flex; flex-direction: column; background: var(--panel);
   2018 │   border: 1px solid var(--border); border-radius: 12px;
   2019 │   box-shadow: 0 24px 80px rgba(0, 0, 0, 0.55);
   2020 │   overflow: hidden;
   2021 │ }
   2022 │ /* Dim the editor behind the floating panel; clicking it closes (handler wired in mountDock). */
   2023 │ .dock-backdrop { position: fixed; inset: 0; z-index: 59; background: color-mix(in srgb, #000 40%, transparent); }
   2024 │ .dock-resizer { display: none; } /* a centered ~90% floating panel has no bottom edge to drag */
   2025 │ .dock-bar {
   2026 │   flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 10px;
   2027 │   background: var(--sidebar); border-bottom: 1px solid var(--border);
   2028 │   color: var(--text); font-weight: 650; font-size: 12px;
   2029 │ }
   2030 │ .dock-title { margin-right: auto; letter-spacing: 0.02em; }
   2031 │ .dock-btn { border: 0; background: transparent; color: var(--muted); cursor: pointer; padding: 2px 7px; border-radius: 0; font: inherit; font-weight: 500; }
+  2032 │ .dock-bar button { -webkit-app-region: no-drag; }
+  2033 │ .dock-bar button:not(:disabled) { cursor: pointer; }
+  2034 │ .dock-bar button:disabled { cursor: default; }
   2035 │ .dock-btn:hover { color: var(--text); background: color-mix(in srgb, var(--muted) 22%, transparent); }
   2036 │ .dock-max { font-size: 14px; line-height: 1; }
   2037 │ .dock-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
   2038 │ .dock-body > .mc-modal-text { flex: 1 1 auto; height: auto; }
   2039 │ .dock-body > .mc-merged-body { flex: 1 1 auto; height: auto; }
   2040 │ .dock-body > .mc-memo-body { flex: 1 1 auto; height: auto; }
   2041 │ /* Maximize the floating merged/memo panel to fill the viewport. */
-       │ body.dock-maximized .dock-panel { inset: 0; border-radius: 0; }
+  2042 │ body.dock-maximized .dock-panel { inset: 0; width: auto; transform: none; border-radius: 0; }
   2043 │ /* A maximized writing panel becomes the window's topmost full-viewport surface. Its title therefore needs
-       │    the same native-control reservation as History and the collapsed review toolbar. Normal 90% panels are
+  2044 │    the same native-control reservation as History and the collapsed review toolbar. Normal writing panels are
   2045 │    already inset from every window edge and deliberately keep their compact bar. */
   2046 │ body.native-app.dock-maximized .dock-bar {
   2047 │   min-height: var(--native-titlebar-height);
   2048 │   padding-left: var(--native-title-safe-left);
   2049 │   -webkit-app-region: drag;
   2050 │ }
        ⋯ 197 unchanged lines folded ⋯
   2248 │   .diff-toolbar-meta .review-status { display: none; }
   2249 │   .diff-pane-header { grid-template-columns: 1fr; }
   2250 │   .diff-pane-base { display: none; }
   2251 │   .d2h-files-diff { grid-template-columns: 1fr; }
   2252 │   .d2h-file-side-diff:first-child { border-right: 0; border-bottom: 1px solid var(--border); }
   2253 │   .mc-diff-connectors { display: none; }
-       │   .dock-panel { inset: 2vh 2vw; }
-       │   .mc-inline-editor-host { width: calc(100% - 40px); }
+  2254 │   .dock-panel { top: 2vh; bottom: 2vh; width: calc(100vw - 4vw); }
+  2255 │   .mc-inline-editor-host { width: min(920px, calc(100% - 40px)); }
   2256 │ }
   2257 │ @media (max-width: 700px) {
   2258 │   .quick-open-search-options { align-items: stretch; flex-direction: column; gap: 5px; }
   2259 │   .quick-open-extension-field { justify-content: space-between; }
   2260 │   #quick-open-extensions { width: min(240px, 60vw); }
   2261 │ }
        ⋯ 800 unchanged lines folded ⋯
```
