# src/review-bodies.ts

A file this change creates — +143 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
+     1 │ import { createHash } from "node:crypto";
+     2 │ import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
+     3 │ import { dirname, join } from "node:path";
+     4 │ import { canonicalWorkspaceRoot, git } from "./git.js";
+     5 │ 
+     6 │ // Everything about a built review that the MAIN process needs, and nothing that builds one. The split is not
+     7 │ // tidiness: review-workspace.ts reaches buildDiffReview, and through it diff2html and highlight.js — 100ms of
+     8 │ // parse that only the build worker has any use for, and that app-main was paying on every cold start to call
+     9 │ // reviewBodyCount and hash a watch signature. Main imports this file; the worker imports both.
+    10 │ 
+    11 │ export type ReviewWorkspaceOptions = {
+    12 │   root: string;
+    13 │   base?: string;
+    14 │   // What to CALL the base on the toolbar pill. The compare dropdown resolves a branch to its merge-base
+    15 │   // before diffing (see app-main's set-compare-mode), and a 7-char SHA on the pill answers a question nobody
+    16 │   // asked — the reader picked "main", so the pill says main.
+    17 │   baseLabel?: string;
+    18 │   target?: string; // A→B compare: right/new side revision (undefined = working tree)
+    19 │   staged: boolean;
+    20 │   includeUntracked: boolean;
+    21 │   context: number;
+    22 │   ignoreWhitespace: boolean;
+    23 │ };
+    24 │ 
+    25 │ // One file, appended in build order, with a [start, length] pair per diff. A slice read is what a body costs
+    26 │ // to fetch — no parse, no index of its own, and nothing retained between requests.
+    27 │ export function reviewBodiesFile(target: string): string {
+    28 │   return join(dirname(target), "bodies.diff");
+    29 │ }
+    30 │ export function writeReviewBodies(target: string, diffs: string[]): { file: string; offsets: number[] } {
+    31 │   const file = reviewBodiesFile(target);
+    32 │   const offsets: number[] = [];
+    33 │   const chunks: Buffer[] = [];
+    34 │   let at = 0;
+    35 │   for (const diff of diffs) {
+    36 │     const buffer = Buffer.from(diff, "utf8");
+    37 │     offsets.push(at, buffer.length);
+    38 │     chunks.push(buffer);
+    39 │     at += buffer.length;
+    40 │   }
+    41 │   writeFileSync(file, Buffer.concat(chunks));
+    42 │   return { file, offsets };
+    43 │ }
+    44 │ 
+    45 │ export function readReviewBody(bodies: { file: string; offsets: number[] } | undefined, index: number): string {
+    46 │   if (!bodies || !Number.isInteger(index) || index < 0) return "";
+    47 │   const start = bodies.offsets[index * 2];
+    48 │   const length = bodies.offsets[index * 2 + 1];
+    49 │   if (start === undefined || !length) return "";
+    50 │   let fd: number | undefined;
+    51 │   try {
+    52 │     fd = openSync(bodies.file, "r");
+    53 │     const buffer = Buffer.allocUnsafe(length);
+    54 │     readSync(fd, buffer, 0, length, start);
+    55 │     return buffer.toString("utf8");
+    56 │   } catch {
+    57 │     return ""; // the build that wrote it has been replaced; the caller re-asks after the next one
+    58 │   } finally {
+    59 │     if (fd !== undefined) { try { closeSync(fd); } catch { /* already gone */ } }
+    60 │   }
+    61 │ }
+    62 │ // The one caller that needs every diff at once (folding context open, which searches the review for a path).
+    63 │ // It reads the file in one go and throws the strings away with the call — the opposite of holding them.
+    64 │ export function allReviewBodies(bodies: { file: string; offsets: number[] } | undefined): string[] {
+    65 │   if (!bodies || !bodies.offsets.length) return [];
+    66 │   let raw: Buffer;
+    67 │   try { raw = readFileSync(bodies.file); } catch { return []; }
+    68 │   const out: string[] = [];
+    69 │   for (let at = 0; at < bodies.offsets.length; at += 2) {
+    70 │     const start = bodies.offsets[at];
+    71 │     const length = bodies.offsets[at + 1];
+    72 │     out.push(raw.subarray(start, start + length).toString("utf8"));
+    73 │   }
+    74 │   return out;
+    75 │ }
+    76 │ // How many files this build carried, for the callers that only need the count.
+    77 │ export function reviewBodyCount(bodies: { file: string; offsets: number[] } | undefined): number {
+    78 │   return bodies ? bodies.offsets.length / 2 : 0;
+    79 │ }
+    80 │ 
+    81 │ // The watcher depends on the same review inputs as the full builder, but intentionally hashes only the
+    82 │ // unified diff and upstream revision. This cheap probe keeps the main process responsive between changes.
+    83 │ export function reviewDiffSignature(
+    84 │   options: ReviewWorkspaceOptions,
+    85 │   reviewBase?: string,
+    86 │   reviewUpstream?: string,
+    87 │ ): string {
+    88 │   const base = reviewBase ?? options.base;
+    89 │   const upstreamRevision = reviewUpstream ? git(options.root, ["rev-parse", reviewUpstream]) : "";
+    90 │   // NOT the unified diff. This runs on the watch tick and on every activation, in the MAIN process, and the
+    91 │   // diff of a large review is enormous: on a 1,352-file compare `git diff` was 15s of blocked main thread per
+    92 │   // sweep, plus 1.6s decoding 106 MB to a string and 4s hashing it — the app-wide lag a workspace switch had.
+    93 │   //
+    94 │   // The question being asked is only "has anything changed since the last build". `--raw` answers it exactly:
+    95 │   // one line per path with the blob hashes and status, which move if and only if content moves, and it is
+    96 │   // kilobytes rather than megabytes. Untracked files carry their own (path, size, mtime) because they have no
+    97 │   // blob yet. The REAL signature is still the one the build computes from the diff itself.
+    98 │   const root = canonicalWorkspaceRoot(options.root ?? process.cwd());
+    99 │   const args = ["diff", "--no-ext-diff", "--find-renames", "--relative", "--raw", "--abbrev=40"];
+   100 │   if (options.target) args.push(options.base ?? "HEAD", options.target);
+   101 │   else if (options.staged) args.push("--cached");
+   102 │   else args.push(options.base ?? "HEAD");
+   103 │   args.push("--", ".");
+   104 │   const raw = git(root, args);
+   105 │   // `--raw` names the new blob only when there IS one. An unstaged edit has not been hashed yet, so git prints
+   106 │   // all-zeros for that side and the line does not move when the file's content does — the probe would sleep
+   107 │   // through exactly the edits the watch exists for. Stat what the raw output names, which is what the working
+   108 │   // tree has to say for itself.
+   109 │   const touched = raw.split("\n").filter(Boolean).map((line) => {
+   110 │     const paths = line.split("\t").slice(1);
+   111 │     return paths.map((path) => {
+   112 │       try {
+   113 │         const stat = statSync(join(root, path));
+   114 │         return `${path}\0${stat.size}\0${Math.round(stat.mtimeMs)}`;
+   115 │       } catch { return `${path}\0gone`; }
+   116 │     }).join("\t");
+   117 │   }).join("\n");
+   118 │   const untracked = options.includeUntracked && !options.target
+   119 │     ? git(root, ["ls-files", "--others", "--exclude-standard", "--", "."])
+   120 │         .split("\n").filter(Boolean)
+   121 │         .map((path) => {
+   122 │           try {
+   123 │             const stat = statSync(join(root, path));
+   124 │             return `${path}\0${stat.size}\0${Math.round(stat.mtimeMs)}`;
+   125 │           } catch { return `${path}\0gone`; }
+   126 │         })
+   127 │         .join("\n")
+   128 │     : "";
+   129 │   return createHash("sha1")
+   130 │     .update(base ?? "HEAD")
+   131 │     .update("\n")
+   132 │     .update(upstreamRevision)
+   133 │     .update("\n")
+   134 │     .update(options.staged ? "staged" : "worktree")
+   135 │     .update("\n")
+   136 │     .update(raw)
+   137 │     .update("\n")
+   138 │     .update(touched)
+   139 │     .update("\n")
+   140 │     .update(untracked)
+   141 │     .digest("hex");
+   142 │ }
+   143 │ 
```
