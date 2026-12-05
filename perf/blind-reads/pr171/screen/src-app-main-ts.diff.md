# src/app-main.ts

1340 lines — +12 −4.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
      1 │ import { appendFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, watch as watchFs, writeFileSync } from "node:fs";
      2 │ import { execFile, spawn, spawnSync } from "node:child_process";
      3 │ import { homedir, tmpdir } from "node:os";
      4 │ import { dirname, isAbsolute, join, relative, resolve } from "node:path";
      5 │ import { fileURLToPath } from "node:url";
      6 │ import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } from "electron";
      7 │ import type { WebContents } from "electron";
-       │ import { commonGitDir, git, gitAsync, isBranchRef, isCommitSha, isGitRepository, resolveWorkspaceRoot, validateReviewBase } from "./git.js";
+     8 │ import { git, gitAsync, isBranchRef, isCommitSha, isGitRepository, resolveWorkspaceRoot, validateReviewBase } from "./git.js";
      9 │ import { renderWelcomeHtml } from "./render.js";
     10 │ import { makeTranslator, normalizeLocale, type Locale } from "./i18n.js";
     11 │ import { relaunchUpdatedApp, selfUpdateInstallAttempts } from "./self-update.js";
     12 │ import { bundlePathFor, installPackagedUpdate, isNewerVersion, macDmgAsset } from "./app-update.js";
     13 │ import { openSymbolCache } from "./analysis-cache.js";
+    14 │ import { reclaimServerCaches } from "./server-cache.js";
     15 │ import { ProjectAnalysis } from "./analysis.js";
     16 │ import { ReviewPerformanceTrace } from "./perf.js";
     17 │ import type { SourceFile, WhitespaceMode } from "./types.js";
-       │ import { workspaceDataDirectory, workspaceReviewFile, workspaceSymbolCacheFile } from "./workspace-data.js";
+    18 │ import { repositorySymbolCacheFile, workspaceDataDirectory, workspaceReviewFile } from "./workspace-data.js";
     19 │ import { kakapoIconCssVariable, kakapoIconHtml } from "./brand.js";
     20 │ import { reviewBodyCount, reviewDiffSignature } from "./review-bodies.js";
     21 │ import { ReviewBuilder, type BuildSnapshot } from "./review-builder.js";
     22 │ import { resolveReadMark, usableCompareBase } from "./patch-sets.js";
     23 │ import { handoffRoot } from "./handoff.js";
     24 │ import { localRevisionFor, lookupPullRequest, parsePullRequestRef, remoteSlug } from "./github-pr.js";
        ⋯ 610 unchanged lines folded ⋯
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
        ⋯ 170 unchanged lines folded ⋯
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
        ⋯ 63 unchanged lines folded ⋯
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
-       │   const shared = commonGitDir(root).replace(/[\\/]\.git$/, "");
-       │   return workspaceSymbolCacheFile(app.getPath("userData"), shared || root);
+   913 │   return repositorySymbolCacheFile(app.getPath("userData"), root);
    914 │ }
    915 │ 
    916 │ function createWindow(root: string, explicitRoot = true): WinState {
    917 │   const themeLight = isLightTheme();
    918 │   const win = new BrowserWindow({
    919 │     width: 1440, height: 960, minWidth: 960, minHeight: 640, show: false, title: APP_TITLE,
        ⋯ 421 unchanged lines folded ⋯
```
