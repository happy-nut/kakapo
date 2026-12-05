# src/comments-file.ts

A file this change creates — +148 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
+     1 │ import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";
+     2 │ import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
+     3 │ import { dirname } from "node:path";
+     4 │ import { kakapoGitDataFile } from "./git.js";
+     5 │ 
+     6 │ // ONE store for the whole review conversation. A reviewer's question, an agent's answer, an agent's Explain
+     7 │ // note and a follow-up to any of them are the same thing — a comment with an author and, optionally, a parent
+     8 │ // — so they live in one file as one list, instead of the three stores this replaces (comments in the app's
+     9 │ // settings blob, answers.json, annotations.json), each with its own shape, lifetime and sync path.
+    10 │ //
+    11 │ // JSONL, not JSON: an agent replies by APPENDING one line, which is the write it is least likely to get
+    12 │ // wrong (no in-place field edit inside a nested array, no chance of truncating someone else's turn), and a
+    13 │ // half-written trailing line costs one record instead of the whole file. It is also far cheaper to read into
+    14 │ // an agent's context than an indented document that repeats every key.
+    15 │ export type ThreadRecord = {
+    16 │   id: number;
+    17 │   re?: number; // the record this replies to; absent on a root comment
+    18 │   by?: "me" | "agent"; // absent = the reviewer
+    19 │   kind?: "q" | "c" | "note"; // absent = "q"; "note" is an agent's unprompted explanation
+    20 │   path?: string;
+    21 │   line?: number;
+    22 │   from?: number;
+    23 │   to?: number;
+    24 │   side?: "old" | "new";
+    25 │   anchor?: string; // the commented line's text, so the comment can follow it when the file changes
+    26 │   title?: string;
+    27 │   addressed?: boolean;
+    28 │   text: string;
+    29 │ };
+    30 │ 
+    31 │ // `.git/worktrees/<name>/kakapo/comments.jsonl` (or `.git/kakapo/comments.jsonl` for a non-worktree clone).
+    32 │ // git never tracks its own `.git/` contents, so this never shows up in `git status`, but it still sits inside
+    33 │ // the worktree filesystem a cwd-sandboxed coding agent can reach — unlike a path under Electron's userData
+    34 │ // directory, which sits outside the repo entirely. Undefined outside a git repo (the renderer then falls
+    35 │ // back to its own localStorage copy, which is all a browser/static build ever had).
+    36 │ export function commentsFilePath(root: string): string | undefined {
+    37 │   return kakapoGitDataFile(root, "comments.jsonl");
+    38 │ }
+    39 │ 
+    40 │ // The file teaches its own format, so the prompt handed to an agent only has to name the path.
+    41 │ const HEADER = [
+    42 │   "# kakapo review thread — one JSON object per line, oldest first. Lines starting with # are ignored.",
+    43 │   '# Reply to a comment:  {"id":<highest id + 1>,"re":<id you are answering>,"by":"agent","text":"markdown"}',
+    44 │   '# Leave a note of your own:  {"id":<highest id + 1>,"by":"agent","kind":"note","path":"repo/relative.ts","line":42,"text":"markdown"}',
+    45 │   "# APPEND only. Never rewrite, reorder or renumber the lines already here.",
+    46 │ ];
+    47 │ 
+    48 │ export function readThread(file: string | undefined): ThreadRecord[] {
+    49 │   if (!file || !existsSync(file)) return [];
+    50 │   let raw = "";
+    51 │   try {
+    52 │     raw = readFileSync(file, "utf8");
+    53 │   } catch {
+    54 │     return [];
+    55 │   }
+    56 │   const records: ThreadRecord[] = [];
+    57 │   for (const line of raw.split("\n")) {
+    58 │     const trimmed = line.trim();
+    59 │     if (!trimmed || trimmed.startsWith("#")) continue;
+    60 │     try {
+    61 │       const record = JSON.parse(trimmed) as ThreadRecord;
+    62 │       // A line the agent is still writing parses as garbage: drop that ONE record and keep the rest, rather
+    63 │       // than throwing away a conversation because its last line arrived half-formed.
+    64 │       if (record && typeof record === "object" && Number.isFinite(record.id)) records.push(record);
+    65 │     } catch {
+    66 │       /* skip this line */
+    67 │     }
+    68 │   }
+    69 │   return records;
+    70 │ }
+    71 │ 
+    72 │ export function writeThread(file: string, records: ThreadRecord[]): void {
+    73 │   mkdirSync(dirname(file), { recursive: true });
+    74 │   writeFileSync(file, HEADER.concat(records.map((record) => JSON.stringify(record))).join("\n") + "\n");
+    75 │ }
+    76 │ 
+    77 │ // mtime+size: a bare stat gates the read+parse, so an idle poll tick costs one syscall.
+    78 │ function fileSignature(file: string | undefined): string | undefined {
+    79 │   if (!file || !existsSync(file)) return undefined;
+    80 │   try {
+    81 │     const stat = statSync(file);
+    82 │     return `${stat.mtimeMs}:${stat.size}`;
+    83 │   } catch {
+    84 │     return undefined;
+    85 │   }
+    86 │ }
+    87 │ 
+    88 │ // Legacy notes, read once: a workspace that was annotated before the stores were unified still has an
+    89 │ // annotations.json, and its notes are folded into the new file the first time the renderer asks for it.
+    90 │ function legacyNotes(root: string): Array<{ path?: string; line?: number; title?: string; text?: string }> {
+    91 │   const file = kakapoGitDataFile(root, "annotations.json");
+    92 │   if (!file || !existsSync(file)) return [];
+    93 │   try {
+    94 │     const doc = JSON.parse(readFileSync(file, "utf8")) as { notes?: unknown };
+    95 │     return Array.isArray(doc.notes) ? (doc.notes as Array<{ path?: string; line?: number; title?: string; text?: string }>) : [];
+    96 │   } catch {
+    97 │     return [];
+    98 │   }
+    99 │ }
+   100 │ 
+   101 │ export type CommentsIpcState = {
+   102 │   win: { isDestroyed(): boolean; webContents: WebContents };
+   103 │   options: { root: string };
+   104 │   commentsFile?: string;
+   105 │   commentsSig?: string;
+   106 │ };
+   107 │ 
+   108 │ type CommentsEvent = IpcMainEvent | IpcMainInvokeEvent;
+   109 │ type CommentsStateResolver = (event: CommentsEvent) => CommentsIpcState | undefined;
+   110 │ 
+   111 │ export function registerCommentsIpc(ipc: IpcMain, stateFromEvent: CommentsStateResolver): void {
+   112 │   ipc.handle("kakapo:comments-read", (event) => {
+   113 │     const state = stateFromEvent(event);
+   114 │     if (!state || !state.commentsFile) return { path: "", exists: false, records: [], legacyNotes: [] };
+   115 │     const exists = existsSync(state.commentsFile);
+   116 │     state.commentsSig = fileSignature(state.commentsFile);
+   117 │     return {
+   118 │       path: state.commentsFile,
+   119 │       exists,
+   120 │       records: readThread(state.commentsFile),
+   121 │       legacyNotes: exists ? [] : legacyNotes(state.options.root),
+   122 │     };
+   123 │   });
+   124 │ 
+   125 │   // The renderer owns editing and sends the whole list it knows about. Anything on disk with a HIGHER id than
+   126 │   // the renderer has seen is a turn an agent appended in the meantime — keep it, or saving an unrelated
+   127 │   // comment would silently swallow the answer that arrived a moment earlier.
+   128 │   ipc.handle("kakapo:comments-write", (event, payload: { records?: ThreadRecord[]; knownMaxId?: number }) => {
+   129 │     const state = stateFromEvent(event);
+   130 │     if (!state || !state.commentsFile || !Array.isArray(payload?.records)) return { ok: false };
+   131 │     const knownMaxId = Number(payload.knownMaxId) || 0;
+   132 │     const arrived = readThread(state.commentsFile).filter((record) => record.id > knownMaxId);
+   133 │     writeThread(state.commentsFile, payload.records.concat(arrived));
+   134 │     state.commentsSig = fileSignature(state.commentsFile); // our own write must not come back as a change
+   135 │     return { ok: true, path: state.commentsFile, arrived };
+   136 │   });
+   137 │ }
+   138 │ 
+   139 │ // Polled on an independent timer by app-main.ts (not gated by --watch): an agent writes into this file
+   140 │ // whether or not the diff itself is being watched. The whole list is pushed — it is small, and a full swap
+   141 │ // cannot drift the way a delta can.
+   142 │ export function syncCommentsFile(state: CommentsIpcState): void {
+   143 │   if (!state.commentsFile || state.win.isDestroyed()) return;
+   144 │   const sig = fileSignature(state.commentsFile);
+   145 │   if (!sig || sig === state.commentsSig) return;
+   146 │   state.commentsSig = sig;
+   147 │   state.win.webContents.send("kakapo:comments-update", { records: readThread(state.commentsFile) });
+   148 │ }
```
