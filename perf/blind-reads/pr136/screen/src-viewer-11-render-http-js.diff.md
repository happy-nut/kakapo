# src/viewer/11-render-http.js

1127 lines — +165 −9.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 766 unchanged lines folded ⋯
    767 │         if (file && body) body.innerHTML = renderHttpTable(file);
    768 │       }
    769 │     });
    770 │   }
    771 │ }
    772 │ 
+   773 │ // Painting a big file is 85-93% of what a reviewer waits through when they follow a definition: measured in
+   774 │ // the real app, a 30k-line destination took 782ms end to end, of which the language server was 62ms and the
+   775 │ // rest was building every line into the DOM. So a big file paints the rows around the caret first and fills
+   776 │ // the rest in afterwards, with exact-height spacers standing in for what is not there yet — nothing shifts
+   777 │ // under the reader when a spacer becomes real rows, because source rows are a fixed monospace height
+   778 │ // (the same assumption scheduleSourceReveal already computes scroll from).
+   779 │ //
+   780 │ // Anything that needs a row that has not been built yet calls flushSourceRows() first, which finishes the
+   781 │ // job synchronously — so the worst case is exactly today's behaviour, and no caller has to learn about a
+   782 │ // row that might not exist.
+   783 │ // A FUNCTION, not module-level constants: this file is one slice of a concatenated bundle, and a session
+   784 │ // restored into the source view renders a table from an earlier slice during load — before anything
+   785 │ // declared here has been assigned. As `let` that read throws; as `var` it reads `undefined`, which silently
+   786 │ // produced a NaN window and painted zero rows. Function declarations hoist, so this is readable from the
+   787 │ // first render on. (TOKEN_SETS below is the same hazard, found the same way.)
+   788 │ function sourceProgressiveLimits() {
+   789 │   return {
+   790 │     minRows: 2000,   // below this a single-shot render is already fast — 74ms at 1k lines, measured
+   791 │     windowRows: 400, // painted immediately, around the caret
+   792 │     chunkRows: 2000, // appended per frame afterwards
+   793 │   };
+   794 │ }
+   795 │ // Declared WITHOUT initialisers on purpose. `var` hoists the declaration but runs the assignment when the
+   796 │ // statement is reached — and a session restored into the source view renders a table from an earlier slice
+   797 │ // during script load, so `= null` here would run AFTER that render and wipe the fill it had just set up.
+   798 │ // The file stayed at its first window forever, and the chunk timer's id was lost with it. Undefined reads
+   799 │ // as "no fill outstanding", which is the same thing null meant.
+   800 │ var sourceFill;      // { path, rowStarts, build } while a fill is outstanding
+   801 │ var sourceFillTimer; // the outstanding chunk timer, if any
+   802 │ 
+   803 │ function sourceRowSpacerHtml(fromRow, toRow, height) {
+   804 │   return '<tr class="source-spacer" data-spacer-from="' + fromRow + '" data-spacer-to="' + toRow
+   805 │     + '" style="height:' + height + 'px"><td colspan="2"></td></tr>';
+   806 │ }
+   807 │ 
+   808 │ // Replace one spacer with the rows it stands for. Splitting rather than doing the whole spacer keeps a
+   809 │ // single frame short; `limit` of 0 means "all of it".
+   810 │ function expandSourceSpacer(spacer, limit) {
+   811 │   if (!sourceFill || !spacer) return false;
+   812 │   const from = Number(spacer.dataset.spacerFrom);
+   813 │   const to = Number(spacer.dataset.spacerTo);
+   814 │   if (!(to > from)) { spacer.remove(); return false; }
+   815 │   // Fill from the END of a leading spacer and the START of a trailing one, so growth always happens next
+   816 │   // to the rows already on screen and the reader's viewport never moves.
+   817 │   const leading = spacer.nextElementSibling && spacer.nextElementSibling.classList.contains('source-row');
+   818 │   const count = limit > 0 ? Math.min(limit, to - from) : to - from;
+   819 │   const start = leading ? to - count : from;
+   820 │   const end = start + count;
+   821 │   const html = sourceFill.build(start, end);
+   822 │   const rest = leading ? [from, start] : [end, to];
+   823 │   const frag = document.createElement('tbody');
+   824 │   frag.innerHTML = html;
+   825 │   const rows = Array.prototype.slice.call(frag.children);
+   826 │   const parent = spacer.parentNode;
+   827 │   if (!parent) return false;
+   828 │   rows.forEach(function (row) { parent.insertBefore(row, spacer); });
+   829 │   if (rest[1] > rest[0]) {
+   830 │     spacer.dataset.spacerFrom = String(rest[0]);
+   831 │     spacer.dataset.spacerTo = String(rest[1]);
+   832 │     spacer.style.height = ((rest[1] - rest[0]) * (sourceRowHeight() || 18)) + 'px';
+   833 │     if (leading) parent.insertBefore(spacer, rows[0]);
+   834 │   } else {
+   835 │     spacer.remove();
+   836 │   }
+   837 │   return true;
+   838 │ }
+   839 │ 
+   840 │ /** Finish every outstanding row of the open file, now. Cheap when there is nothing left to do. */
+   841 │ function flushSourceRows() {
+   842 │   const body = document.getElementById('source-body');
+   843 │   if (!sourceFill || !body) return;
+   844 │   let spacer;
+   845 │   let guard = 0;
+   846 │   while ((spacer = body.querySelector('.source-spacer')) && guard++ < 500) expandSourceSpacer(spacer, 0);
+   847 │   const filled = sourceFill.path;
+   848 │   sourceFill = undefined;
+   849 │   sourceRowsCompleted(filled);
+   850 │ }
+   851 │ 
+   852 │ // Comments and the blame gutter decorate rows, and they ran when only the window existed. Re-run them once
+   853 │ // the rest has arrived rather than teaching each one to wait.
+   854 │ function sourceRowsCompleted(path) {
+   855 │   const viewer = document.getElementById('source-viewer');
+   856 │   if (!viewer || viewer.dataset.openPath !== path) return;
+   857 │   try { renderSourceComments(); } catch (e) {}
+   858 │   try { refreshSourceBlamePaint(path); } catch (e) {}
+   859 │   try { refreshSourceDiagnostics(path); } catch (e) {}
+   860 │ }
+   861 │ 
+   862 │ // A timer, not requestAnimationFrame. The first fill is scheduled from the render itself, and a session
+   863 │ // restored into the source view renders during script load — an rAF asked for at that point never fired
+   864 │ // under jsdom, so the file stayed at its first window forever and only the tests noticed. Chunk work does
+   865 │ // not need frame alignment anyway; it needs to not be in the way of the first paint.
+   866 │ function scheduleSourceFill() {
+   867 │   if (sourceFillTimer || !sourceFill) return;
+   868 │   sourceFillTimer = setTimeout(function () {
+   869 │     sourceFillTimer = undefined;
+   870 │     const body = document.getElementById('source-body');
+   871 │     if (!sourceFill || !body) return;
+   872 │     const spacer = body.querySelector('.source-spacer');
+   873 │     if (!spacer) { sourceFill = undefined; return; }
+   874 │     expandSourceSpacer(spacer, sourceProgressiveLimits().chunkRows);
+   875 │     if (body.querySelector('.source-spacer')) { scheduleSourceFill(); return; }
+   876 │     const filled = sourceFill.path;
+   877 │     sourceFill = undefined;
+   878 │     sourceRowsCompleted(filled);
+   879 │   }, 16);
+   880 │ }
+   881 │ 
    882 │ function renderSourceTable(file, query) {
    883 │   const normalizedQuery = query.trim().toLowerCase();
    884 │   const lines = file.content.split(/\r?\n/);
    885 │   // Past ~10k lines, skip syntax highlighting: tokenizing every line is ~half the render cost (measured
    886 │   // ~4.5ms/1000 lines) and blocks the renderer, while plain escaped rows keep the exact same line structure
    887 │   // comments/caret/search/find anchor on — only color is lost, the way editors drop highlighting past a size.
    888 │   const renderLanguage = lines.length > 10000 ? 'text' : (file.language || 'text');
    889 │   // Markup files carry two other languages inside them; everything else is one language for every line.
    890 │   const lineLanguages = renderLanguage === 'markup' ? markupBlockLanguages(lines) : null;
    891 │   const languageAt = (index) => (lineLanguages ? lineLanguages[index] : renderLanguage);
    892 │   const cursor = viewerCursor && viewerCursor.path === file.path ? viewerCursor : null;
    893 │   const changedSet = new Set(file.changedLines || []);
    894 │   const folds = normalizedQuery ? [] : sourceFoldRanges(file);
    895 │   const foldAt = new Map(folds.map((fold) => [fold.start, fold]));
-       │   const rows = [];
+   896 │ 
+   897 │   // One entry per VISUAL row — a collapsed fold occupies a single row — which is the unit every window
+   898 │   // index and spacer height below is counted in. Building it is a cheap walk; what costs is highlighting,
+   899 │   // and that only happens for rows actually built.
+   900 │   const rowStarts = [];
    901 │   for (let index = 0; index < lines.length; index += 1) {
+   902 │     rowStarts.push(index);
+   903 │     const fold = foldAt.get(index);
+   904 │     if (fold) index = fold.end;
+   905 │   }
+   906 │ 
+   907 │   const rowHtml = (index) => {
    908 │     const line = lines[index];
    909 │     const fold = foldAt.get(index);
    910 │     const hit = normalizedQuery.length > 0 && line.toLowerCase().includes(normalizedQuery);
    911 │     const isCursorLine = Boolean(cursor && cursor.lineIndex === index);
    912 │     const isSymbolTarget = Boolean(cursor && cursor.targetLine === index);
    913 │     const isChanged = changedSet.has(index + 1);
    914 │     const classes = [
    915 │       'source-row',
    916 │       fold?.kind === 'imports' ? 'source-fold-row' : '',
    917 │       fold?.kind === 'block' ? 'source-block-folded' : '',
    918 │       hit ? 'search-hit' : '',
    919 │       isChanged ? 'changed-line' : '',
    920 │       isCursorLine ? 'cursor-line' : '',
    921 │       isSymbolTarget ? 'symbol-target' : '',
    922 │     ].filter(Boolean).join(' ');
    923 │     if (fold?.kind === 'imports') {
    924 │       const count = fold.end - fold.start + 1;
-       │       rows.push([
+   925 │       return [
    926 │         '<tr class="' + classes + '" data-line-index="' + index + '" data-fold-end="' + fold.end + '">',
    927 │         '<td class="num">' + String(index + 1) + (fold.end > index ? '–' + String(fold.end + 1) : '') + '</td>',
    928 │         '<td class="source-code">' + sourceFoldButtonHtml('imports', count, index, fold.end) + '</td>',
    929 │         '</tr>',
-       │       ].join(''));
-       │       index = fold.end;
-       │       continue;
+   930 │       ].join('');
    931 │     }
    932 │     const foldButton = fold?.kind === 'block'
    933 │       ? sourceFoldButtonHtml('block', fold.end - fold.start, fold.start, fold.end)
    934 │       : '';
-       │     rows.push([
+   935 │     return [
    936 │       '<tr class="' + classes + '" data-line-index="' + index + '">',
    937 │       '<td class="num">' + String(index + 1) + '</td>',
    938 │       '<td class="source-code">' + highlightLine(line, languageAt(index)) + foldButton + '</td>',
    939 │       '</tr>',
-       │     ].join(''));
-       │     if (fold?.kind === 'block') index = fold.end;
+   940 │     ].join('');
+   941 │   };
+   942 │   const build = (fromRow, toRow) => {
+   943 │     let out = '';
+   944 │     for (let row = Math.max(0, fromRow); row < Math.min(rowStarts.length, toRow); row += 1) {
+   945 │       out += rowHtml(rowStarts[row]);
+   946 │     }
+   947 │     return out;
+   948 │   };
+   949 │ 
+   950 │   // A search paints hit classes across the whole file, and a small file is already fast, so both render in
+   951 │   // one shot and leave no fill outstanding.
+   952 │   const limits = sourceProgressiveLimits();
+   953 │   sourceFill = undefined;
+   954 │   if (normalizedQuery || rowStarts.length < limits.minRows) {
+   955 │     return '<table class="source-table"><tbody>' + build(0, rowStarts.length) + '</tbody></table>';
+   956 │   }
+   957 │ 
+   958 │   // The window goes around the caret, because following a definition lands there and that is the only part
+   959 │   // the reader is looking at.
+   960 │   let cursorRow = 0;
+   961 │   if (cursor) {
+   962 │     let lo = 0;
+   963 │     let hi = rowStarts.length - 1;
+   964 │     while (lo < hi) { // last row whose start line is <= the caret, so a folded caret lands on its fold row
+   965 │       const mid = (lo + hi + 1) >> 1;
+   966 │       if (rowStarts[mid] <= cursor.lineIndex) lo = mid; else hi = mid - 1;
+   967 │     }
+   968 │     cursorRow = lo;
+   969 │   }
+   970 │   const half = Math.floor(limits.windowRows / 2);
+   971 │   const windowStart = Math.max(0, Math.min(cursorRow - half, rowStarts.length - limits.windowRows));
+   972 │   const windowEnd = Math.min(rowStarts.length, windowStart + limits.windowRows);
+   973 │   const rowPx = sourceRowHeight() || 18;
+   974 │   let html = '';
+   975 │   if (windowStart > 0) html += sourceRowSpacerHtml(0, windowStart, windowStart * rowPx);
+   976 │   html += build(windowStart, windowEnd);
+   977 │   if (windowEnd < rowStarts.length) {
+   978 │     html += sourceRowSpacerHtml(windowEnd, rowStarts.length, (rowStarts.length - windowEnd) * rowPx);
    979 │   }
-       │   return '<table class="source-table"><tbody>' + rows.join('') + '</tbody></table>';
+   980 │   sourceFill = { path: file.path, rowStarts: rowStarts, build: build };
+   981 │   scheduleSourceFill();
+   982 │   return '<table class="source-table"><tbody>' + html + '</tbody></table>';
    983 │ }
    984 │ 
    985 │ // A .svelte/.vue/.html file is markup wrapping a <script> and a <style>, and highlighting it as one
    986 │ // language leaves whichever part is not markup completely plain. The renderer has every line in order, so
    987 │ // walk them once and record which block each line is in; highlightLine is then handed the language the line
    988 │ // is actually written in. Mirrors blockLanguageScanner in highlight.ts, which does the same for the diff.
        ⋯ 139 unchanged lines folded ⋯
```
