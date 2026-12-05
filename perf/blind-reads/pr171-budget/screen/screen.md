# What kakapo shows for this change

Comparing: HEAD→Working tree

## Changed files, as the window lists them

- app-main.ts+12−4
- server-cache.ts+86

## Where the window says to start reading (⌘5)

 1. src/app-main.ts — setTimeout() callback
    setTimeout() callback: nothing in this project calls it · no changed test names this file
 2. src/server-cache.ts — ServerCacheScope
    ServerCacheScope: nothing in this project calls it · no changed test names this file

## The diff, as the window paints it — first 150 changed lines in the order above

A reader's half hour covers about 150 changed lines, and this change has 101.
What follows is the first 150 of them, taken in the order the ⌘5 section lists the files.


### src/app-main.ts

```
        │ 
      1 │ import { appendFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, watch as watchFs, writeFileSync } from "node:fs";
      2 │ import { execFile, spawn, spawnSync } from "node:child_process";
      3 │ import { homedir, tmpdir } from "node:os";
      4 │ import { dirname, isAbsolute, join, relative, resolve } from "node:path";
      5 │ import { fileURLToPath } from "node:url";
      6 │ import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } from "electron";
      7 │ import type { WebContents } from "electron";
~     8 │ import { git, gitAsync, isBranchRef, isCommitSha, isGitRepository, resolveWorkspaceRoot, validateReviewBase } from "./git.js";
      9 │ import { renderWelcomeHtml } from "./render.js";
     10 │ import { makeTranslator, normalizeLocale, type Locale } from "./i18n.js";
     11 │ import { relaunchUpdatedApp, selfUpdateInstallAttempts } from "./self-update.js";
     12 │ import { bundlePathFor, installPackagedUpdate, isNewerVersion, macDmgAsset } from "./app-update.js";
     13 │ import { openSymbolCache } from "./analysis-cache.js";
+    14 │ import { reclaimServerCaches } from "./server-cache.js";
     15 │ import { ProjectAnalysis } from "./analysis.js";
     16 │ import { ReviewPerformanceTrace } from "./perf.js";
     17 │ import type { SourceFile, WhitespaceMode } from "./types.js";
~    18 │ import { repositorySymbolCacheFile, workspaceDataDirectory, workspaceReviewFile } from "./workspace-data.js";
     19 │ import { kakapoIconCssVariable, kakapoIconHtml } from "./brand.js";
     20 │ import { reviewBodyCount, reviewDiffSignature } from "./review-bodies.js";
     21 │ import { ReviewBuilder, type BuildSnapshot } from "./review-builder.js";
     22 │ import { resolveReadMark, usableCompareBase } from "./patch-sets.js";
     23 │ import { handoffRoot } from "./handoff.js";
     24 │ import { localRevisionFor, lookupPullRequest, parsePullRequestRef, remoteSlug } from "./github-pr.js";
     25 │ import { decideWatchTick, shouldPushUpdate } from "./watch-decision.js";
     26 │ import { compareSelectionFor, parseReviewArgs, readOption } from "./cli-args.js";
     27 │ import { ByteBudgetCache, errorMessage, escapeAttr, escapeHtml } from "./util.js";
     28 │ import { AppPreferences } from "./app-preferences.js";
     29 │ import { compareDefaultRef, registerReviewIpc } from "./app-review-ipc.js";
     30 │ import { registerSettingsIpc } from "./app-settings-ipc.js";
        │ 
    629 │ 
    630 │   setShortcutOverrides(preferences.readGlobal()[SHORTCUT_OVERRIDES_KEY]);
    631 │   buildApplicationMenu();
    632 │ 
    633 │   if (options.explicitRoot || isGitRepository(options.root)) {
    634 │     pendingFirstBuild = reviewBuilder.build(reviewPath(options.root), options, APP_TITLE, true);
    635 │     pendingFirstBuild.catch(() => {});
    636 │   }
    637 │ 
    638 │   const first = createWindow(options.root, options.explicitRoot);
    639 │   first.options.openPath = options.openPath;
    640 │   setInterval(watchLspWeight, LSP_WATCHDOG_MS);
+   641 │   setTimeout(() => {
+   642 │     reclaimServerCaches().then((reclaimed) => {
+   643 │       if (reclaimed.length) console.error(`[kakapo] reclaimed ${reclaimed.length} language-server caches unused for 30 days`);
+   644 │     }, () => { });
+   645 │   }, SERVER_CACHE_RECLAIM_DELAY_MS).unref?.();
    646 │ }).catch((error: unknown) => {
    647 │   console.error(errorMessage(error));
    648 │   app.quit();
    649 │ });
    650 │ else app.quit();
    651 │ 
    652 │ function finishQuit(): void {
    653 │   quitConfirmed = true;
    654 │   app.quit();
    655 │ }
    656 │ 
    657 │ app.on("window-all-closed", () => {
        │ 
    816 │       { role: "minimize" },
    817 │       { role: "zoom" },
    818 │       { type: "separator" },
    819 │       { label: t("menu.closeTab"), accelerator: "CommandOrControl+W", click: () => sendToFocused("kakapo:close-tab") },
    820 │       { label: t("menu.closeWindow"), click: () => BrowserWindow.getFocusedWindow()?.close() },
    821 │     ],
    822 │   });
    823 │   Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
    824 │ }
    825 │ 
    826 │ const LSP_FLEET_BUDGET_MB = 900;
    827 │ const LSP_TOTAL_BUDGET_MB = 2400;
+   828 │ const SERVER_CACHE_RECLAIM_DELAY_MS = 20_000;
    829 │ const LSP_WATCHDOG_MS = 5 * 60_000;
    830 │ const LSP_WEIGHT_EXEMPT_FAMILIES = new Set(["kotlin"]);
    831 │ 
    832 │ function recycleFleet(state: WinState, why: string): void {
    833 │   console.log(`kakapo: language servers for ${state.options.root} ${why} — recycling the fleet`);
    834 │   state.analysis.dispose();
    835 │   if (isVisibleWorkspace(state)) {
    836 │     state.analysis = makeAnalysis(state.options.root, () => state);
    837 │     scheduleAnalysisPrewarm(state);
    838 │   } else {
    839 │     state.analysisSuspended = true;
    840 │   }
        │ 
    892 │     onStatus: (status) => {
    893 │       const state = getState();
    894 │       if (!state || state.win.isDestroyed()) return;
    895 │       state.win.webContents.send("kakapo:analysis-status", status);
    896 │       const cache = analysis.symbolCacheStats();
    897 │       state.perf.mark("analysis-status", {
    898 │         generation: status.generation,
    899 │         phase: status.phase,
    900 │         server: status.server ?? "",
    901 │         source: status.serverSource ?? "",
    902 │         cacheHits: cache?.hits ?? 0,
    903 │         cacheMisses: cache?.misses ?? 0,
+   904 │         indexedFiles: status.indexedFiles ?? 0,
+   905 │         reusedFiles: status.reusedFiles ?? 0,
    906 │       });
    907 │     },
    908 │   });
    909 │   return analysis;
    910 │ }
    911 │ 
    912 │ function symbolCacheFile(root: string): string {
-   904 │   const shared = commonGitDir(root).replace(/[\\/]\.git$/, "");
~   913 │   return repositorySymbolCacheFile(app.getPath("userData"), root);
    914 │ }
    915 │ 
    916 │ function createWindow(root: string, explicitRoot = true): WinState {
    917 │   const themeLight = isLightTheme();
    918 │   const win = new BrowserWindow({
    919 │     width: 1440, height: 960, minWidth: 960, minHeight: 640, show: false, title: APP_TITLE,
    920 │     icon: windowIcon, backgroundColor: themeLight ? "#f5f5f5" : "#202124", autoHideMenuBar: true,
    921 │     webPreferences: {
    922 │       preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
    923 │       // Chromium's built-in PDF viewer is a "plugin", and Electron ships with plugins off — without this an
    924 │       // <embed type="application/pdf"> renders as an empty box. It enables PDFium and nothing else: NPAPI/Flash
    925 │       // are long gone from Chromium, so this is not a general extension surface. See renderPdfView.
```

### src/server-cache.ts

```
        │ 
+     1 │ import { createHash } from "node:crypto";
+     2 │ import { mkdirSync, readdirSync, statSync, utimesSync } from "node:fs";
+     3 │ import { rm } from "node:fs/promises";
+     4 │ import { tmpdir } from "node:os";
+     5 │ import { join, resolve } from "node:path";
+     6 │ 
+     7 │ export type ServerCacheScope = "shared" | "worktree";
+     8 │ 
+     9 │ export const SERVER_CACHE_DIRECTORIES: Record<string, string> = {
+    10 │   go: "kakapo-go",
+    11 │   rust: "kakapo-rust",
+    12 │   java: "kakapo-jdtls",
+    13 │   kotlin: "kakapo-kotlin",
+    14 │   ruby: "kakapo-sorbet",
+    15 │   php: "kakapo-phpactor",
+    16 │ };
+    17 │ 
+    18 │ export const SERVER_CACHE_SCOPES: Record<string, ServerCacheScope> = {
+    19 │   go: "shared",
+    20 │   rust: "worktree",
+    21 │   java: "worktree",
+    22 │   kotlin: "worktree",
+    23 │   ruby: "worktree",
+    24 │   php: "worktree",
+    25 │ };
+    26 │ 
+    27 │ export const SHARED_CACHE_KEY = "shared";
+    28 │ 
+    29 │ const RECLAIM_UNUSED_DAYS = 30;
+    30 │ const RECLAIM_PER_RUN = 24;
+    31 │ 
+    32 │ export function serverCacheKey(family: string, root: string): string {
+    33 │   if (SERVER_CACHE_SCOPES[family] === "shared") return SHARED_CACHE_KEY;
+    34 │   return createHash("sha256").update(resolve(root)).digest("hex").slice(0, 16);
+    35 │ }
+    36 │ 
+    37 │ export function serverCacheDirectory(family: string, root: string, base: string = tmpdir()): string {
+    38 │   const directory = SERVER_CACHE_DIRECTORIES[family];
+    39 │   if (!directory) throw new Error(`no language-server cache directory is declared for "${family}"`);
+    40 │   return join(base, directory, serverCacheKey(family, root));
+    41 │ }
+    42 │ 
+    43 │ export function markServerCacheUsed(directory: string): void {
+    44 │   try {
+    45 │     mkdirSync(directory, { recursive: true });
+    46 │     const now = new Date();
+    47 │     utimesSync(directory, now, now);
+    48 │   } catch { }
+    49 │ }
+    50 │ 
+    51 │ export function reclaimableServerCaches(
+    52 │   options: { base?: string; unusedForDays?: number; now?: number; limit?: number } = {},
+    53 │ ): string[] {
+    54 │   const base = options.base ?? tmpdir();
+    55 │   const days = options.unusedForDays ?? RECLAIM_UNUSED_DAYS;
+    56 │   const cutoff = (options.now ?? Date.now()) - days * 86_400_000;
+    57 │   const limit = options.limit ?? RECLAIM_PER_RUN;
+    58 │   const stale: string[] = [];
+    59 │   for (const [family, directory] of Object.entries(SERVER_CACHE_DIRECTORIES)) {
+    60 │     if (SERVER_CACHE_SCOPES[family] === "shared") continue;
+    61 │     let keys: string[];
+    62 │     try { keys = readdirSync(join(base, directory)); } catch { continue; }
+    63 │     for (const key of keys) {
+    64 │       if (stale.length >= limit) return stale;
+    65 │       const candidate = join(base, directory, key);
+    66 │       try {
+    67 │         const info = statSync(candidate);
+    68 │         if (info.isDirectory() && info.mtimeMs < cutoff) stale.push(candidate);
+    69 │       } catch { }
+    70 │     }
+    71 │   }
+    72 │   return stale;
+    73 │ }
+    74 │ 
+    75 │ export async function reclaimServerCaches(
+    76 │   options: { base?: string; unusedForDays?: number; now?: number; limit?: number } = {},
+    77 │ ): Promise<string[]> {
+    78 │   const reclaimed: string[] = [];
+    79 │   for (const directory of reclaimableServerCaches(options)) {
+    80 │     try {
+    81 │       await rm(directory, { recursive: true, force: true });
+    82 │       reclaimed.push(directory);
+    83 │     } catch { }
+    84 │   }
+    85 │   return reclaimed;
+    86 │ }
```
