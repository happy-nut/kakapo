# src/server-cache.ts

A file this change creates — +86 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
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
