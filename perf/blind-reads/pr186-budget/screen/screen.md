# What kakapo shows for this change

Comparing: HEAD→Working tree

## Changed files, as the window lists them

- 05-keymap.js+470

## Where the window says to start reading (⌘5)

 1. src/viewer/05-keymap.js — dpath1
    dpath1: 3 of 6 callers outside this change · no changed test names this file

## The diff, as the window paints it — first 150 changed lines in the order above

A reader's half hour covers about 150 changed lines, and this change has 470.
What follows is the first 150 of them, taken in the order the ⌘5 section lists the files.


### src/viewer/05-keymap.js

The window has more of this file below; your budget ran out here.

```
        │ 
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
```
