# src/analysis-index.ts

A file this change creates — +232 −0.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
+     1 │ import { spawn } from "node:child_process";
+     2 │ import { readFile } from "node:fs/promises";
+     3 │ import { extname, isAbsolute, join, relative, resolve } from "node:path";
+     4 │ import type { AnalysisLocation } from "./lsp.js";
+     5 │ import { findRipgrepBinary } from "./search.js";
+     6 │ 
+     7 │ export type SymbolRecord = AnalysisLocation & {
+     8 │   name: string;
+     9 │   symbolKind: string;
+    10 │   declaration: string;
+    11 │   container?: string;
+    12 │ };
+    13 │ 
+    14 │ export type IndexedFile = { path: string; content: string };
+    15 │ 
+    16 │ export type RegexIndex = {
+    17 │   files: Map<string, string>;
+    18 │   codeLines: Map<string, string[]>;
+    19 │   definitions: Map<string, SymbolRecord[]>;
+    20 │   symbols: SymbolRecord[];
+    21 │ };
+    22 │ 
+    23 │ const CODE_EXTENSIONS = new Set([
+    24 │   ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".rb", ".go", ".rs", ".java", ".kt", ".kts",
+    25 │   ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hxx", ".php", ".cs", ".swift", ".scala", ".vue", ".svelte",
+    26 │   ".graphql", ".gql", ".proto", ".sql", ".json", ".yaml", ".yml", ".toml",
+    27 │ ]);
+    28 │ const MAX_INDEX_FILES = 30_000;
+    29 │ const MAX_INDEX_FILE_BYTES = 1_000_000;
+    30 │ 
+    31 │ const DECLARATION_PATTERNS: Array<{ kind: string; re: RegExp }> = [
+    32 │   { kind: "function", re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/ },
+    33 │   { kind: "class", re: /^\s*(?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|annotation|static|export|default|expect|actual|value)\s+)*(class|interface|object|enum|trait|struct)\s+([A-Za-z_$][A-Za-z0-9_$]*)/ },
+    34 │   { kind: "type", re: /^\s*(?:export\s+)?(interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/ },
+    35 │   { kind: "variable", re: /^\s*(?:export\s+)?(?:const|let|var|val)\s+([A-Za-z_$][A-Za-z0-9_$]*)/ },
+    36 │   { kind: "function", re: /^\s*(?:(?:public|private|protected|internal|abstract|final|open|override|suspend|inline|operator|static|async)\s+)*(?:fun|def|fn|func)\s+([A-Za-z_$][A-Za-z0-9_$]*)/ },
+    37 │   { kind: "method", re: /^\s*(?:(?:public|private|protected|internal|abstract|final|open|override|suspend|inline|operator|static|async)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*(?::\s*[^=]+)?\s*(?:\{|=>)/ },
+    38 │ ];
+    39 │ 
+    40 │ const HASH_COMMENT_EXTENSIONS = new Set([".py", ".rb", ".yaml", ".yml", ".toml"]);
+    41 │ const DOUBLE_DASH_COMMENT_EXTENSIONS = new Set([".sql"]);
+    42 │ 
+    43 │ // Preserve offsets while blanking comments and strings. Every heuristic consumer shares this one lexical
+    44 │ // policy, so definitions, references, and workspace symbols cannot silently disagree about what is code.
+    45 │ export function maskNonCode(content: string, path: string): string[] {
+    46 │   const extension = extname(path).toLowerCase();
+    47 │   const hashComments = HASH_COMMENT_EXTENSIONS.has(extension);
+    48 │   const doubleDashComments = DOUBLE_DASH_COMMENT_EXTENSIONS.has(extension);
+    49 │   const tripleQuotes = extension === ".py";
+    50 │   let blockComment = false;
+    51 │   let tripleQuote = "";
+    52 │   return content.split(/\r?\n/).map((line) => {
+    53 │     const out = line.split("");
+    54 │     let quote = "";
+    55 │     let escaped = false;
+    56 │     for (let index = 0; index < line.length; index += 1) {
+    57 │       const nextTwo = line.slice(index, index + 2);
+    58 │       const nextThree = line.slice(index, index + 3);
+    59 │       if (blockComment) {
+    60 │         out[index] = " ";
+    61 │         if (nextTwo === "*/") {
+    62 │           out[index + 1] = " ";
+    63 │           index += 1;
+    64 │           blockComment = false;
+    65 │         }
+    66 │         continue;
+    67 │       }
+    68 │       if (tripleQuote) {
+    69 │         out[index] = " ";
+    70 │         if (nextThree === tripleQuote) {
+    71 │           out[index + 1] = out[index + 2] = " ";
+    72 │           index += 2;
+    73 │           tripleQuote = "";
+    74 │         }
+    75 │         continue;
+    76 │       }
+    77 │       if (quote) {
+    78 │         out[index] = " ";
+    79 │         if (escaped) escaped = false;
+    80 │         else if (line[index] === "\\") escaped = true;
+    81 │         else if (line[index] === quote) quote = "";
+    82 │         continue;
+    83 │       }
+    84 │       if (tripleQuotes && (nextThree === '\"\"\"' || nextThree === "'''")) {
+    85 │         tripleQuote = nextThree;
+    86 │         out[index] = out[index + 1] = out[index + 2] = " ";
+    87 │         index += 2;
+    88 │         continue;
+    89 │       }
+    90 │       if (nextTwo === "/*") {
+    91 │         out[index] = out[index + 1] = " ";
+    92 │         index += 1;
+    93 │         blockComment = true;
+    94 │         continue;
+    95 │       }
+    96 │       if (nextTwo === "//" || (doubleDashComments && nextTwo === "--") || (hashComments && line[index] === "#")) {
+    97 │         for (let rest = index; rest < out.length; rest += 1) out[rest] = " ";
+    98 │         break;
+    99 │       }
+   100 │       if (line[index] === "'" || line[index] === '\"' || line[index] === "`") {
+   101 │         quote = line[index];
+   102 │         out[index] = " ";
+   103 │       }
+   104 │     }
+   105 │     return out.join("");
+   106 │   });
+   107 │ }
+   108 │ 
+   109 │ function declarationFromLine(path: string, line: string, lineIndex: number, sourceLine = line): SymbolRecord | undefined {
+   110 │   for (const pattern of DECLARATION_PATTERNS) {
+   111 │     const match = pattern.re.exec(line);
+   112 │     if (!match) continue;
+   113 │     const name = match[2] && ["class", "interface", "object", "enum", "trait", "struct", "type"].includes(match[1]) ? match[2] : match[1];
+   114 │     if (!name || /^(if|for|while|switch|catch)$/.test(name)) continue;
+   115 │     return {
+   116 │       path,
+   117 │       lineIndex,
+   118 │       column: Math.max(0, line.indexOf(name)),
+   119 │       name,
+   120 │       symbolKind: pattern.kind === "class" ? String(match[1] || "class") : pattern.kind,
+   121 │       declaration: sourceLine,
+   122 │       text: sourceLine,
+   123 │     };
+   124 │   }
+   125 │   return undefined;
+   126 │ }
+   127 │ 
+   128 │ export function buildRegexSymbolIndex(files: IndexedFile[]): RegexIndex {
+   129 │   const fileMap = new Map<string, string>();
+   130 │   const codeLines = new Map<string, string[]>();
+   131 │   const definitions = new Map<string, SymbolRecord[]>();
+   132 │   const symbols: SymbolRecord[] = [];
+   133 │   for (const file of files) {
+   134 │     const path = file.path.replace(/\\/g, "/");
+   135 │     if (documentPath(path)) continue;
+   136 │     fileMap.set(path, file.content);
+   137 │     const lines = file.content.split(/\r?\n/);
+   138 │     const masked = maskNonCode(file.content, path);
+   139 │     const python = extname(path).toLowerCase() === ".py";
+   140 │     const pythonClasses: Array<{ name: string; indent: number }> = [];
+   141 │     codeLines.set(path, masked);
+   142 │     for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
+   143 │       const code = masked[lineIndex];
+   144 │       const trimmed = code.trim();
+   145 │       const indent = code.match(/^[ \t]*/)?.[0].replace(/\t/g, "    ").length ?? 0;
+   146 │       if (python && trimmed && !trimmed.startsWith("@")) {
+   147 │         while (pythonClasses.length && indent <= pythonClasses[pythonClasses.length - 1].indent) pythonClasses.pop();
+   148 │       }
+   149 │       const record = declarationFromLine(path, code, lineIndex, lines[lineIndex]);
+   150 │       if (!record) continue;
+   151 │       if (python && pythonClasses.length && indent > pythonClasses[pythonClasses.length - 1].indent) {
+   152 │         record.container = pythonClasses[pythonClasses.length - 1].name;
+   153 │         if (record.symbolKind === "function") record.symbolKind = "method";
+   154 │       }
+   155 │       symbols.push(record);
+   156 │       const entries = definitions.get(record.name) ?? [];
+   157 │       entries.push(record);
+   158 │       definitions.set(record.name, entries);
+   159 │       if (python && record.symbolKind === "class") pythonClasses.push({ name: record.name, indent });
+   160 │     }
+   161 │   }
+   162 │   return { files: fileMap, codeLines, definitions, symbols };
+   163 │ }
+   164 │ 
+   165 │ async function listProjectFiles(root: string): Promise<string[]> {
+   166 │   const rg = findRipgrepBinary();
+   167 │   if (!rg) return [];
+   168 │   return new Promise((resolveFiles) => {
+   169 │     const child = spawn(rg, ["--files", "--hidden", "--no-messages", "-g", "!.git/**"], {
+   170 │       cwd: root,
+   171 │       stdio: ["ignore", "pipe", "ignore"],
+   172 │       windowsHide: true,
+   173 │     });
+   174 │     let output = "";
+   175 │     child.stdout.setEncoding("utf8");
+   176 │     child.stdout.on("data", (chunk: string) => {
+   177 │       if (output.length < 20_000_000) output += chunk;
+   178 │       else child.kill();
+   179 │     });
+   180 │     child.once("error", () => resolveFiles([]));
+   181 │     child.once("close", () => {
+   182 │       const files = output.split(/\r?\n/)
+   183 │         .map((path) => path.trim().replace(/\\/g, "/"))
+   184 │         .filter((path) => path && CODE_EXTENSIONS.has(extname(path).toLowerCase()) && !documentPath(path))
+   185 │         .slice(0, MAX_INDEX_FILES);
+   186 │       resolveFiles(files);
+   187 │     });
+   188 │   });
+   189 │ }
+   190 │ 
+   191 │ export async function buildProjectIndex(root: string): Promise<RegexIndex> {
+   192 │   const paths = await listProjectFiles(root);
+   193 │   const files: IndexedFile[] = [];
+   194 │   for (let offset = 0; offset < paths.length; offset += 32) {
+   195 │     const batch = paths.slice(offset, offset + 32);
+   196 │     const loaded = await Promise.all(batch.map(async (path): Promise<IndexedFile | undefined> => {
+   197 │       try {
+   198 │         const content = await readFile(join(root, path), "utf8");
+   199 │         if (Buffer.byteLength(content, "utf8") > MAX_INDEX_FILE_BYTES || content.includes("\0")) return undefined;
+   200 │         return { path, content };
+   201 │       } catch {
+   202 │         return undefined;
+   203 │       }
+   204 │     }));
+   205 │     for (const file of loaded) if (file) files.push(file);
+   206 │     await new Promise<void>((resolveBatch) => setImmediate(resolveBatch));
+   207 │   }
+   208 │   return buildRegexSymbolIndex(files);
+   209 │ }
+   210 │ 
+   211 │ export function safeRelativePath(root: string, path: string | undefined): string | undefined {
+   212 │   if (!path || isAbsolute(path)) return undefined;
+   213 │   const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
+   214 │   const absolute = resolve(root, normalized);
+   215 │   const rel = relative(root, absolute).replace(/\\/g, "/");
+   216 │   if (!rel || rel.startsWith("../")) return undefined;
+   217 │   return rel;
+   218 │ }
+   219 │ 
+   220 │ export function identifierAt(text: string, column: number): string | undefined {
+   221 │   const position = Math.max(0, Math.min(column, text.length));
+   222 │   const re = /[A-Za-z_$][A-Za-z0-9_$]*/g;
+   223 │   let match: RegExpExecArray | null;
+   224 │   while ((match = re.exec(text))) {
+   225 │     if (position >= match.index && position <= match.index + match[0].length) return match[0];
+   226 │   }
+   227 │   return undefined;
+   228 │ }
+   229 │ 
+   230 │ export function documentPath(path: string): boolean {
+   231 │   return /\.(?:md|mdx|txt|rst|adoc)$/i.test(path) || /(^|\/)(docs?|documentation|notes?|release-notes)(\/|$)/i.test(path);
+   232 │ }
```
