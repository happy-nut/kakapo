# src/app-main.ts

2095 lines — +14 −29.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 23 unchanged lines folded ⋯
     24 │ import { AppPreferences } from "./app-preferences.js";
     25 │ import { registerReviewIpc } from "./app-review-ipc.js";
     26 │ import { registerSettingsIpc } from "./app-settings-ipc.js";
     27 │ import { registerMemoIpc } from "./app-memo-ipc.js";
     28 │ import { registerProjectPathIpc } from "./app-path-ipc.js";
     29 │ import { registerTerminalIpc, ptyReaper, killWorkspaceTerminals } from "./app-terminal-ipc.js";
-       │ import { registerAnswersIpc, syncAnswersFile, answersFilePath } from "./answers-ipc.js";
-       │ import { registerAnnotationsIpc, refreshAnnotationsIfChanged } from "./app-annotations-ipc.js";
+    30 │ import { registerCommentsIpc, syncCommentsFile, commentsFilePath } from "./comments-file.js";
     31 │ import { registerTileMenuIpc } from "./app-tile-menu-ipc.js";
     32 │ import type { IPty } from "node-pty";
     33 │ import { installWindowSurfaceRecovery } from "./window-layout.js";
     34 │ import { HUB_WIDTH, HUB_EXPANDED, TITLEBAR_H } from "./constants.js";
     35 │ import { collectUsageStats } from "./usage-stats.js";
     36 │ import { hubHtml, modalOverlayHtml } from "./shell-pages.js";
        ⋯ 31 unchanged lines folded ⋯
     68 │   win: ReviewSurface;
     69 │   options: AppOptions; // this window's repo + diff flags (root + ignoreWhitespace are per-window)
     70 │   signature: string;
     71 │   refreshing: boolean;
     72 │   refreshTimer?: NodeJS.Timeout;
     73 │   analysisWarmTimer?: NodeJS.Timeout;
-       │   // Agent-answers exchange (see answers-ipc.ts): this window's answers.json path, its poll timer (runs
-       │   // independent of --watch), the last raw file content seen (change short-circuit), and the last known
-       │   // answer/answeredAt per comment seq (delta computation).
-       │   answersFile?: string;
-       │   answersFileSig?: string;
-       │   answersTimer?: NodeJS.Timeout;
-       │   lastAnswers?: Map<number, { answer: string | null; answeredAt: string | null }>;
+    74 │   // The review conversation (see comments-file.ts): this window's comments.jsonl path, the last-seen
+    75 │   // mtime+size, and the poll timer that picks up whatever an agent appended — all independent of --watch.
+    76 │   commentsFile?: string;
+    77 │   commentsSig?: string;
+    78 │   commentsTimer?: NodeJS.Timeout;
     79 │   bodyDiffs: string[]; // Phase 2 lazy-LOAD: raw per-file diffs rendered for THIS window's renderer on demand
     80 │   bodyCache: Map<number, string>; // rendered per-file diff bodies, scoped to the current build
     81 │   sourceFiles: Map<string, SourceFile>; // source content stays in main; renderer requests one open file at a time
     82 │   analysis: ProjectAnalysis; // LSP-first project analysis + main-process regex fallback
     83 │   analysisSuspended: boolean;
     84 │   idleTimer?: NodeJS.Timeout;
        ⋯ 31 unchanged lines folded ⋯
    116 │   ensureFullIndex?: () => Promise<void>; // materialize the deferred full project index into sourceFiles, once
    117 │   fullIndexInFlight?: Promise<void>; // dedups concurrent project-index pulls onto one worker build
    118 │   // Monotonic per-window build counter. Every build off the worker stamps its request; when the result
    119 │   // returns, a stale stamp (a newer build was requested, or the window closed) means the result is dropped.
    120 │   buildSeq: number;
    121 │   disposeWindowSurfaceRecovery: () => void;
-       │   annotationsTimer?: NodeJS.Timeout; // Explain: polls this workspace's annotations.json, independent of --watch
-       │   annotationsSig: string; // last-seen annotations.json mtime+size (agent-written inline diff notes)
-       │   annotationNotes: unknown[]; // last-parsed note list, served immediately to a reloading renderer
    122 │ };
    123 │ 
    124 │ // `npm run dev` sets KAKAPO_DEV=1 so a locally-built app announces itself — a window-title suffix
    125 │ // plus a boot log with its on-disk path — making it obvious whether `kakapo` launched THIS checkout or
    126 │ // the globally-installed package (their version numbers can be identical; the path is the tell).
    127 │ const DEV_BUILD = process.env.KAKAPO_DEV === "1";
        ⋯ 171 unchanged lines folded ⋯
    299 │ }
    300 │ 
    301 │ // The composition root supplies window-scoped state; the adapter owns review/query IPC details.
    302 │ registerReviewIpc(ipcMain, stateFromEvent);
    303 │ registerProjectPathIpc(ipcMain, shell, stateFromEvent);
    304 │ registerTerminalIpc(ipcMain, stateFromEvent);
-       │ registerAnswersIpc(ipcMain, stateFromEvent);
-       │ registerAnnotationsIpc(ipcMain, stateFromEvent);
+   305 │ registerCommentsIpc(ipcMain, stateFromEvent);
    306 │ registerTileMenuIpc(ipcMain, { getShellWindow: () => shellWindow, isLightTheme, getTranslate: tr });
    307 │ // Theme + locale are global settings; re-theme the native chrome and broadcast to every window when either changes.
    308 │ // One UI scale for the whole app. Each surface is its own WebContents (the rail, every review view, the modal
    309 │ // overlay), so a CSS-only setting would have to be replicated into three documents — and would still miss the
    310 │ // px-based layout the diff caret and gutters measure. Chromium's zoom factor scales all of it uniformly.
    311 │ const UI_SCALE_KEY = "kakapo-ui-scale";
        ⋯ 901 unchanged lines folded ⋯
   1213 │       }, 0);
   1214 │     } else if (activated.bootStarted) {
   1215 │       // This workspace's pollers were paused while it was hidden (isVisibleWorkspace). Catch up now rather
   1216 │       // than up to a tick later, so a switch still lands on the current diff/answers/annotations. The
   1217 │       // suspended branch above already rebuilds everything, hence the else.
   1218 │       if (activated.options.watch) void refreshIfChanged(activated);
-       │       void syncAnswersFile(activated);
-       │       refreshAnnotationsIfChanged(activated);
+  1219 │       syncCommentsFile(activated);
   1220 │     }
   1221 │     if (!activated.bootStarted) {
   1222 │       activated.bootStarted = true;
   1223 │       void bootWindow(activated, isLightTheme());
   1224 │     }
   1225 │     if (activated.win.isDetached()) {
        ⋯ 428 unchanged lines folded ⋯
   1654 │     buildSeq: 0,
   1655 │     perf,
   1656 │     lastDiffSig: "",
   1657 │     reviewBase: undefined,
   1658 │     reviewUpstream: undefined,
   1659 │     disposeWindowSurfaceRecovery: () => {},
-       │     annotationsSig: "",
-       │     annotationNotes: [],
   1660 │   };
   1661 │   state.ensureFullIndex = () => ensureFullProjectIndex(state);
   1662 │   const id = view.webContents.id;
   1663 │   states.set(id, state);
   1664 │   layoutWorkspaceViews();
   1665 │   persistWorkspaceSession(resolvedRoot);
        ⋯ 87 unchanged lines folded ⋯
   1753 │ }
   1754 │ 
   1755 │ // Stop this window's pollers. Idempotent, and clears the handles so a re-arm on window reuse can't leak the
   1756 │ // previous set.
   1757 │ function clearWatchTimers(state: WinState): void {
   1758 │   if (state.refreshTimer) { clearInterval(state.refreshTimer); state.refreshTimer = undefined; }
-       │   if (state.answersTimer) { clearInterval(state.answersTimer); state.answersTimer = undefined; }
-       │   if (state.annotationsTimer) { clearInterval(state.annotationsTimer); state.annotationsTimer = undefined; }
+  1759 │   if (state.commentsTimer) { clearInterval(state.commentsTimer); state.commentsTimer = undefined; }
   1760 │ }
   1761 │ 
   1762 │ // Arm this window's pollers (clearing any prior set first): the --watch diff refresh (opt-in), the
   1763 │ // agent-answers sync, and the Explain annotations poll — all independent of --watch, since an agent can write
   1764 │ // answers/notes whether or not the diff itself is being polled. The one immediate answers sync catches up on
   1765 │ // anything written before this window existed (annotations have no such backlog concern).
   1766 │ function armWatchTimers(state: WinState): void {
   1767 │   clearWatchTimers(state);
   1768 │   if (state.options.watch) state.refreshTimer = setInterval(() => { if (isVisibleWorkspace(state)) void refreshIfChanged(state); }, WATCH_INTERVAL_MS);
-       │   state.answersTimer = setInterval(() => { if (isVisibleWorkspace(state)) void syncAnswersFile(state); }, WATCH_INTERVAL_MS);
-       │   void syncAnswersFile(state);
-       │   state.annotationsTimer = setInterval(() => { if (isVisibleWorkspace(state)) refreshAnnotationsIfChanged(state); }, WATCH_INTERVAL_MS);
+  1769 │   state.commentsTimer = setInterval(() => { if (isVisibleWorkspace(state)) syncCommentsFile(state); }, WATCH_INTERVAL_MS);
+  1770 │   syncCommentsFile(state);
   1771 │ }
   1772 │ 
   1773 │ // Only the workspace on screen is worth polling. A hidden one produced nothing a user could see while its
   1774 │ // --watch tick shelled out to `git diff` over the whole worktree every second — N open workspaces meant N
   1775 │ // permanent per-second walks of N trees, forever (issue #24). Every poller compares a signature, so a hidden
   1776 │ // workspace simply catches up on its first tick after it becomes visible; activateWorkspace kicks one
        ⋯ 50 unchanged lines folded ⋯
   1827 │     // interval that nothing will ever clear, leaking it and pinning the deleted WinState.
   1828 │     if (state.win.isDestroyed()) return;
   1829 │     try {
   1830 │       // A packaged .app (double-clicked) can launch with no useful cwd repo. Show the welcome screen
   1831 │       // (an Open Folder button) instead of an empty diff. New windows always get a validated repo.
   1832 │       if (app.isPackaged && !isGitRepository(state.options.root)) { void showWelcome(state); return; }
-       │       state.answersFile = answersFilePath(state.options.root);
+  1833 │       state.commentsFile = commentsFilePath(state.options.root);
   1834 │       // Diff-first: paint the diff + changed-file sources now; the full project index is materialized on
   1835 │       // demand (ensureFullProjectIndex) so a large tree's enumeration never blocks first paint. The build
   1836 │       // runs off-main in the worker, so the boot spinner keeps animating while it works.
   1837 │       const firstBuild = await buildReview(state, true);
   1838 │       if (!firstBuild) return; // window closed mid-build, or superseded
   1839 │       state.signature = firstBuild.signature;
        ⋯ 170 unchanged lines folded ⋯
   2010 │   state.perf = new ReviewPerformanceTrace(state.options.root, app.getPath("userData"));
   2011 │   state.perf.mark("review-opened");
   2012 │   state.analysis = makeAnalysis(state.options.root, () => state);
   2013 │   preferences.recordRecentProject(state.options.root); // remember it for the welcome screen's Recent Projects
   2014 │   state.lastDiffSig = ""; // new repo -> force the next watch tick to rebuild
   2015 │   clearWatchTimers(state); // stop the previous repo's pollers before switching this window to the new repo
-       │   state.answersFile = answersFilePath(state.options.root);
-       │   state.answersFileSig = undefined;
-       │   state.lastAnswers = undefined;
-       │   state.annotationsSig = ""; // new repo -> different workspace's notes file, force a fresh read
-       │   state.annotationNotes = [];
+  2016 │   state.commentsFile = commentsFilePath(state.options.root); // new repo -> that worktree's own thread
+  2017 │   state.commentsSig = undefined;
   2018 │   // Diff-first, same as the cold boot: reusing this window for another repo paints its diff without waiting
   2019 │   // on the new tree's full enumeration; the full index is pulled on demand (state.ensureFullIndex persists).
   2020 │   const build = await buildReview(state, true);
   2021 │   if (!build) return; // window closed mid-build, or superseded by another switch
   2022 │   state.signature = build.signature;
   2023 │   if (!state.win.isDestroyed()) await state.win.loadFile(reviewPath(state.options.root));
        ⋯ 72 unchanged lines folded ⋯
```
