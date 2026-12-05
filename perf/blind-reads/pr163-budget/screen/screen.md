# What kakapo shows for this change

Comparing: HEAD→Working tree

## Changed files, as the window lists them

- analysis-index.ts+83−37

## Where the window says to start reading (⌘5)

 1. src/analysis-index.ts — IndexSink
    IndexSink: nothing in this project calls it · no changed test names this file

## The diff, as the window paints it — first 150 changed lines in the order above

A reader's half hour covers about 150 changed lines, and this change has 87.
What follows is the first 150 of them, taken in the order the ⌘5 section lists the files.


### src/analysis-index.ts

```
        │ 
    163 │       path,
    164 │       lineIndex,
    165 │       column: Math.max(0, line.indexOf(name)),
    166 │       name,
    167 │       symbolKind: pattern.kind === "class" ? String(match[1] || "class") : pattern.kind,
    168 │       declaration: sourceLine,
    169 │       text: sourceLine,
    170 │     };
    171 │   }
    172 │   return undefined;
    173 │ }
    174 │ 
+   175 │ type IndexSink = {
+   176 │   fileMap: Map<string, string>;
+   177 │   definitions: Map<string, SymbolRecord[]>;
+   178 │   symbols: SymbolRecord[];
+   179 │ };
+   180 │ 
+   181 │ function indexOneFile(file: IndexedFile, sink: IndexSink): void {
+   182 │   const { fileMap, definitions, symbols } = sink;
+   183 │   const path = file.path.replace(/\\/g, "/");
+   184 │   if (documentPath(path)) return;
+   185 │   fileMap.set(path, file.content);
+   186 │   const lines = file.content.split(/\r?\n/);
+   187 │   const masked = maskNonCode(file.content, path);
+   188 │   const python = extname(path).toLowerCase() === ".py";
+   189 │   const pythonClasses: Array<{ name: string; indent: number }> = [];
+   190 │   // Indent of the `enum class`/`enum` line whose body we are inside, or -1. Entries live at a deeper
+   191 │   // indent than it, and end at the body's closing brace or at the `;` that separates them from members.
+   192 │   let enumIndent = -1;
+   193 │   // `masked` is scanned for declarations below and then dropped — CodeLines re-derives it per file on demand.
+   194 │   for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
+   195 │     const code = masked[lineIndex];
+   196 │     const trimmed = code.trim();
+   197 │     const indent = code.match(/^[ \t]*/)?.[0].replace(/\t/g, "    ").length ?? 0;
+   198 │     if (python && trimmed && !trimmed.startsWith("@")) {
+   199 │       while (pythonClasses.length && indent <= pythonClasses[pythonClasses.length - 1].indent) pythonClasses.pop();
+   200 │     }
+   201 │     if (enumIndent >= 0 && trimmed && indent <= enumIndent && trimmed.startsWith("}")) enumIndent = -1;
+   202 │     const record = declarationFromLine(path, code, lineIndex, lines[lineIndex], enumIndent >= 0 && indent > enumIndent);
+   203 │     if (enumIndent >= 0 && trimmed === ";") enumIndent = -1; // Java/Kotlin: entries end, members begin
+   204 │     if (!record) continue;
+   205 │     if (record.symbolKind === "enum" || /\benum\s+(class\s+)?[A-Za-z_$]/.test(trimmed)) enumIndent = indent;
+   206 │     if (python && pythonClasses.length && indent > pythonClasses[pythonClasses.length - 1].indent) {
+   207 │       record.container = pythonClasses[pythonClasses.length - 1].name;
+   208 │       if (record.symbolKind === "function") record.symbolKind = "method";
+   209 │     }
+   210 │     symbols.push(record);
+   211 │     const entries = definitions.get(record.name) ?? [];
+   212 │     entries.push(record);
+   213 │     definitions.set(record.name, entries);
+   214 │     if (python && record.symbolKind === "class") pythonClasses.push({ name: record.name, indent });
+   215 │   }
+   216 │ }
+   217 │ 
+   218 │ function emptySink(): IndexSink {
+   219 │   return { fileMap: new Map(), definitions: new Map(), symbols: [] };
+   220 │ }
+   221 │ 
+   222 │ const asRegexIndex = (sink: IndexSink): RegexIndex =>
+   223 │   ({ files: sink.fileMap, codeLines: new CodeLines(sink.fileMap), definitions: sink.definitions, symbols: sink.symbols });
+   224 │ 
    225 │ export function buildRegexSymbolIndex(files: IndexedFile[]): RegexIndex {
+   226 │   const sink = emptySink();
~   227 │   for (const file of files) indexOneFile(file, sink);
+   228 │   return asRegexIndex(sink);
+   229 │ }
+   230 │ 
~   231 │ // The same work, yielding to the event loop as it goes.
+   232 │ //
+   233 │ // The scan is the expensive half and it is pure CPU: measured on a 3,000-file repository, reading every
+   234 │ // file took 152 ms (already batched, already yielding) and scanning them took ~1,900 ms in ONE synchronous
+   235 │ // block. This runs in the main process, so that block stalls IPC, the window and every other query for its
+   236 │ // whole duration — a two-second freeze wherever it happens to land.
+   237 │ //
+   238 │ // Chunking does not make it faster, and is not meant to: on that repository the total was 1,832 ms
+   239 │ // synchronous and 1,769 ms chunked. What changes is the longest single stall, which was the whole
+   240 │ // 1,832 ms before.
+   241 │ //
+   242 │ // The budget is in BYTES, not files. Counting files put one 2 MB file in the same uninterrupted chunk as
+   243 │ // seven neighbours, and the two worst stalls left (136 ms and 98 ms) were exactly that; a byte budget
+   244 │ // gives a big file its own boundary. What it cannot do is split one file — a single file at the
+   245 │ // MAX_INDEX_FILE_BYTES ceiling is the floor on this, and chunking inside a file is not worth the seams.
+   246 │ //
+   247 │ // (A sampling timer reports the synchronous version's worst stall as 0 ms, which is the measurement
+   248 │ // failing rather than the code behaving: the sampler never gets to run during the block it is measuring.)
+   249 │ export async function buildRegexSymbolIndexChunked(files: IndexedFile[], budget = 128 * 1024): Promise<RegexIndex> {
~   250 │   const sink = emptySink();
+   251 │   let pending = 0;
    252 │   for (const file of files) {
-   180 │     const path = file.path.replace(/\\/g, "/");
~   253 │     indexOneFile(file, sink);
~   254 │     pending += file.content.length;
-   183 │     const lines = file.content.split(/\r?\n/);
~   255 │     if (pending >= budget) {
-   185 │     const python = extname(path).toLowerCase() === ".py";
-   186 │     const pythonClasses: Array<{ name: string; indent: number }> = [];
-   187 │     // Indent of the `enum class`/`enum` line whose body we are inside, or -1. Entries live at a deeper
-   188 │     // indent than it, and end at the body's closing brace or at the `;` that separates them from members.
~   256 │       pending = 0;
-   190 │     // `masked` is scanned for declarations below and then dropped — CodeLines re-derives it per file on demand.
-   191 │     for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
-   192 │       const code = masked[lineIndex];
-   193 │       const trimmed = code.trim();
-   194 │       const indent = code.match(/^[ \t]*/)?.[0].replace(/\t/g, "    ").length ?? 0;
~   257 │       await new Promise<void>((resolveChunk) => setImmediate(resolveChunk));
-   196 │         while (pythonClasses.length && indent <= pythonClasses[pythonClasses.length - 1].indent) pythonClasses.pop();
-   197 │       }
-   198 │       if (enumIndent >= 0 && trimmed && indent <= enumIndent && trimmed.startsWith("}")) enumIndent = -1;
-   199 │       const record = declarationFromLine(path, code, lineIndex, lines[lineIndex], enumIndent >= 0 && indent > enumIndent);
-   200 │       if (enumIndent >= 0 && trimmed === ";") enumIndent = -1; // Java/Kotlin: entries end, members begin
-   201 │       if (!record) continue;
-   202 │       if (record.symbolKind === "enum" || /\benum\s+(class\s+)?[A-Za-z_$]/.test(trimmed)) enumIndent = indent;
-   203 │       if (python && pythonClasses.length && indent > pythonClasses[pythonClasses.length - 1].indent) {
-   204 │         record.container = pythonClasses[pythonClasses.length - 1].name;
-   205 │         if (record.symbolKind === "function") record.symbolKind = "method";
-   206 │       }
-   207 │       symbols.push(record);
-   208 │       const entries = definitions.get(record.name) ?? [];
-   209 │       entries.push(record);
-   210 │       definitions.set(record.name, entries);
-   211 │       if (python && record.symbolKind === "class") pythonClasses.push({ name: record.name, indent });
    258 │     }
    259 │   }
~   260 │   return asRegexIndex(sink);
    261 │ }
    262 │ 
    263 │ async function listProjectFiles(root: string): Promise<string[]> {
    264 │   const rg = findRipgrepBinary();
    265 │   if (!rg) return [];
    266 │   return new Promise((resolveFiles) => {
    267 │     const child = spawn(rg, ["--files", "--hidden", "--no-messages", "-g", "!.git/**"], {
    268 │       cwd: root,
    269 │       stdio: ["ignore", "pipe", "ignore"],
    270 │       windowsHide: true,
    271 │     });
    272 │     let output = "";
        │ 
    294 │     const loaded = await Promise.all(batch.map(async (path): Promise<IndexedFile | undefined> => {
    295 │       try {
    296 │         const content = await readFile(join(root, path), "utf8");
    297 │         if (Buffer.byteLength(content, "utf8") > MAX_INDEX_FILE_BYTES || content.includes("\0")) return undefined;
    298 │         return { path, content };
    299 │       } catch {
    300 │         return undefined;
    301 │       }
    302 │     }));
    303 │     for (const file of loaded) if (file) files.push(file);
    304 │     await new Promise<void>((resolveBatch) => setImmediate(resolveBatch));
    305 │   }
~   306 │   return buildRegexSymbolIndexChunked(files);
    307 │ }
    308 │ 
    309 │ export function safeRelativePath(root: string, path: string | undefined): string | undefined {
    310 │   if (!path || isAbsolute(path)) return undefined;
    311 │   const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
    312 │   const absolute = resolve(root, normalized);
    313 │   const rel = relative(root, absolute).replace(/\\/g, "/");
    314 │   if (!rel || rel.startsWith("../")) return undefined;
    315 │   return rel;
    316 │ }
    317 │ 
    318 │ // The identifier under `column`, WITH where it starts. The start is not a nicety: a caller that only gets the
```
