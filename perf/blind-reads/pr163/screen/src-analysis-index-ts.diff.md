# src/analysis-index.ts

334 lines — +83 −37.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 168 unchanged lines folded ⋯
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
-       │   const fileMap = new Map<string, string>();
-       │   const definitions = new Map<string, SymbolRecord[]>();
-       │   const symbols: SymbolRecord[] = [];
+   226 │   const sink = emptySink();
+   227 │   for (const file of files) indexOneFile(file, sink);
+   228 │   return asRegexIndex(sink);
+   229 │ }
+   230 │ 
+   231 │ // The same work, yielding to the event loop as it goes.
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
+   250 │   const sink = emptySink();
+   251 │   let pending = 0;
    252 │   for (const file of files) {
-       │     const path = file.path.replace(/\\/g, "/");
-       │     if (documentPath(path)) continue;
-       │     fileMap.set(path, file.content);
-       │     const lines = file.content.split(/\r?\n/);
-       │     const masked = maskNonCode(file.content, path);
-       │     const python = extname(path).toLowerCase() === ".py";
-       │     const pythonClasses: Array<{ name: string; indent: number }> = [];
-       │     // Indent of the `enum class`/`enum` line whose body we are inside, or -1. Entries live at a deeper
-       │     // indent than it, and end at the body's closing brace or at the `;` that separates them from members.
-       │     let enumIndent = -1;
-       │     // `masked` is scanned for declarations below and then dropped — CodeLines re-derives it per file on demand.
-       │     for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
-       │       const code = masked[lineIndex];
-       │       const trimmed = code.trim();
-       │       const indent = code.match(/^[ \t]*/)?.[0].replace(/\t/g, "    ").length ?? 0;
-       │       if (python && trimmed && !trimmed.startsWith("@")) {
-       │         while (pythonClasses.length && indent <= pythonClasses[pythonClasses.length - 1].indent) pythonClasses.pop();
-       │       }
-       │       if (enumIndent >= 0 && trimmed && indent <= enumIndent && trimmed.startsWith("}")) enumIndent = -1;
-       │       const record = declarationFromLine(path, code, lineIndex, lines[lineIndex], enumIndent >= 0 && indent > enumIndent);
-       │       if (enumIndent >= 0 && trimmed === ";") enumIndent = -1; // Java/Kotlin: entries end, members begin
-       │       if (!record) continue;
-       │       if (record.symbolKind === "enum" || /\benum\s+(class\s+)?[A-Za-z_$]/.test(trimmed)) enumIndent = indent;
-       │       if (python && pythonClasses.length && indent > pythonClasses[pythonClasses.length - 1].indent) {
-       │         record.container = pythonClasses[pythonClasses.length - 1].name;
-       │         if (record.symbolKind === "function") record.symbolKind = "method";
-       │       }
-       │       symbols.push(record);
-       │       const entries = definitions.get(record.name) ?? [];
-       │       entries.push(record);
-       │       definitions.set(record.name, entries);
-       │       if (python && record.symbolKind === "class") pythonClasses.push({ name: record.name, indent });
+   253 │     indexOneFile(file, sink);
+   254 │     pending += file.content.length;
+   255 │     if (pending >= budget) {
+   256 │       pending = 0;
+   257 │       await new Promise<void>((resolveChunk) => setImmediate(resolveChunk));
    258 │     }
    259 │   }
-       │   return { files: fileMap, codeLines: new CodeLines(fileMap), definitions, symbols };
+   260 │   return asRegexIndex(sink);
    261 │ }
    262 │ 
    263 │ async function listProjectFiles(root: string): Promise<string[]> {
    264 │   const rg = findRipgrepBinary();
    265 │   if (!rg) return [];
    266 │   return new Promise((resolveFiles) => {
        ⋯ 33 unchanged lines folded ⋯
    300 │         return undefined;
    301 │       }
    302 │     }));
    303 │     for (const file of loaded) if (file) files.push(file);
    304 │     await new Promise<void>((resolveBatch) => setImmediate(resolveBatch));
    305 │   }
-       │   return buildRegexSymbolIndex(files);
+   306 │   return buildRegexSymbolIndexChunked(files);
    307 │ }
    308 │ 
    309 │ export function safeRelativePath(root: string, path: string | undefined): string | undefined {
    310 │   if (!path || isAbsolute(path)) return undefined;
    311 │   const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
    312 │   const absolute = resolve(root, normalized);
        ⋯ 22 unchanged lines folded ⋯
```
