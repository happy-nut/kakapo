// One writer for the escape corpus. The repository a case describes is built here and nowhere else, so the
// tree `node scripts/escape-corpus.mjs build <id>` hands to the app is the same tree
// test/escaping-diffs.test.mjs measures. Two writers for one fixture is how a measured escape becomes a
// measurement of a different tree than the one a reader opens.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, "..", "..", "..", "dist");

export const MANIFEST_PATH = join(HERE, "manifest.json");

const { loadViewer } = await import(join(HERE, "..", "..", "helpers", "dom.mjs"));

let indexModule = null;
let buildModule = null;
async function owners() {
  // The two facts this harness must not invent: where a file's symbols are, and which text in a file is code
  // rather than comment or string. Both have an owner in src/, so the owner answers, and a stub that drifts
  // from the real index cannot make an escape look real.
  if (!indexModule) indexModule = await import(join(DIST, "analysis-index.js"));
  if (!buildModule) buildModule = await import(join(DIST, "build.js"));
  return { ...indexModule, ...buildModule };
}

export function loadManifest() {
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
}

export function loadCases() {
  const manifest = loadManifest();
  return manifest.cases.map((entry) => ({ ...entry, files: expandFiles(entry) }));
}

/**
 * The same case with fewer filler files. This is the negative control for the budget: if the late name is
 * what hides the defect, shrinking the filler changes nothing; if READING_CALLER_BUDGET running out is what
 * hides it, the same file under the same name is asked, answered and ranked first.
 */
export function withFiller(id, count) {
  const raw = loadManifest().cases.find((entry) => entry.id === id);
  if (!raw || !raw.filler) throw new Error(`${id} has no filler to shrink`);
  const entry = { ...raw, filler: { ...raw.filler, count } };
  return { ...entry, files: expandFiles(entry) };
}

/** The same case with one file's post-change text replaced. The negative control for a positional rule. */
export function withFileAfter(id, path, after) {
  const entry = findCase(id);
  return {
    ...entry,
    files: entry.files.map((file) => (file.path === path ? { ...file, after } : file)),
  };
}

export function findCase(id) {
  const found = loadCases().find((entry) => entry.id === id);
  if (!found) throw new Error(`no case named ${id} in ${MANIFEST_PATH}`);
  return found;
}

// A filler file is fifteen-by-eight of nothing: eight functions whose bodies each take one changed line, so
// the file spends eight of the caller budget and earns no reach of its own. Spelling them out in the
// manifest would be 120 declarations of noise; what matters about them is the count.
function expandFiles(entry) {
  const files = entry.files.map((file) => ({ ...file }));
  const filler = entry.filler;
  if (!filler) return files;
  for (let i = 1; i <= filler.count; i++) {
    const stem = String(i).padStart(2, "0");
    const before = [];
    const after = [];
    for (let k = 1; k <= filler.declarations; k++) {
      const name = `mod${stem}step${k}`;
      before.push(`export function ${name}(a) {`, "  const base = a;", `  return base + ${k};`, "}", "");
      after.push(`export function ${name}(a) {`, "  const base = a;", `  return base + (${k});`, "}", "");
    }
    files.push({ path: `${filler.prefix}${stem}.ts`, before, after });
  }
  return files;
}

const text = (lines) => (Array.isArray(lines) ? lines.join("\n") + "\n" : lines);

function generated(spec) {
  const head = ["{", '  "generatedAt": "2026-12-05T00:00:00.000Z",', '  "entries": ['];
  const tail = ["  ]", "}"];
  const body = [];
  let bytes = head.join("\n").length + tail.join("\n").length + spec.needle.length;
  let n = 0;
  while (bytes < spec.bytes) {
    const line = `    { "tenant": ${n}, "plan": "standard", "region": "eu-west-1", "quota": 1000 },`;
    body.push(line);
    bytes += line.length + 1;
    n += 1;
  }
  body.splice(Math.floor(body.length / 2), 0, spec.needle);
  return [...head, ...body, ...tail].join("\n") + "\n";
}

function write(dir, relative, content) {
  const absolute = join(dir, relative);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

/** Build the case's throwaway repository: the baseline committed, the change left in the working tree. */
export function materialize(entry, dir) {
  mkdirSync(dir, { recursive: true });
  const git = (args) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  git(["init", "-q"]);
  git(["config", "user.email", "corpus@kakapo.test"]);
  git(["config", "user.name", "kakapo escape corpus"]);
  git(["config", "commit.gpgsign", "false"]);

  for (const file of entry.files) {
    if (file.before === undefined) continue;
    write(dir, file.path, text(file.before));
  }
  write(dir, ".gitignore", "");
  git(["add", "-A"]);
  git(["commit", "-qm", `baseline for ${entry.id}`]);

  for (const file of entry.files) {
    if (file.generate) write(dir, file.path, generated(file.generate));
    else if (file.deleted) rmSync(join(dir, file.path), { force: true });
    else if (file.after !== undefined) write(dir, file.path, text(file.after));
  }
  return dir;
}

export function materializeTemp(entry) {
  const dir = mkdtempSync(join(tmpdir(), `kakapo-escape-${entry.id}-`));
  return materialize(entry, dir);
}

export async function buildReview(dir, options = {}) {
  const { buildDiffReview } = await owners();
  return buildDiffReview({
    staged: false,
    includeUntracked: true,
    context: 12,
    title: "escape corpus",
    lazyLoad: false,
    app: true,
    root: dir,
    ...options,
  });
}

// What a language server's documentSymbol gives that the name index does not: an end line. The index records
// carry none (src/analysis-index.ts never sets endLineIndex), so the "lsp" engine closes each brace-bearing
// declaration by counting braces over the index's own masked lines, and the "index" engine hands the records
// back untouched. Which of the two a case uses is the case's own declaration, because it changes the answer.
function symbolTable(indexed, { maskNonCode }, engine) {
  const table = new Map();
  for (const file of indexed) {
    const masked = maskNonCode(file.content, file.path);
    const records = (file.symbols || []).map((symbol) => ({ ...symbol }));
    if (engine === "lsp") {
      for (const symbol of records) {
        if (!/^(function|method|class|interface|struct)$/.test(symbol.symbolKind)) continue;
        symbol.endLineIndex = closingLine(masked, symbol.lineIndex);
      }
    }
    table.set(file.path, engine === "lsp"
      ? records.filter((symbol) => typeof symbol.endLineIndex === "number")
      : records);
  }
  return table;
}

function closingLine(masked, start) {
  let depth = 0;
  let seen = false;
  for (let i = start; i < masked.length; i++) {
    for (const ch of masked[i]) {
      if (ch === "{") { depth += 1; seen = true; }
      else if (ch === "}") depth -= 1;
    }
    if (seen && depth <= 0) return i;
  }
  return seen ? masked.length - 1 : start;
}

function callSites(indexed, { maskNonCode }, name) {
  const out = [];
  const pattern = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\(`);
  for (const file of indexed) {
    const masked = maskNonCode(file.content, file.path);
    masked.forEach((line, lineIndex) => {
      if (!pattern.test(line)) return;
      const declared = (file.symbols || []).some((s) => s.name === name && s.lineIndex === lineIndex);
      if (declared) return;
      out.push({ path: file.path, lineIndex, column: line.indexOf(name), name, text: line.trim() });
    });
  }
  return out;
}

async function indexWorkingTree(dir) {
  const api = await owners();
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: dir, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  const files = [];
  for (const path of listed) {
    if (!api.indexablePath(path)) continue;
    let content = "";
    try { content = readFileSync(join(dir, path), "utf8"); } catch { continue; }
    if (!api.indexableContent(content)) continue;
    files.push({ path, content });
  }
  const index = api.buildRegexSymbolIndex(files);
  const byPath = new Map();
  for (const symbol of index.symbols) {
    if (!byPath.has(symbol.path)) byPath.set(symbol.path, []);
    byPath.get(symbol.path).push(symbol);
  }
  return files.map((file) => ({ ...file, symbols: byPath.get(file.path) || [] }));
}

/**
 * The analysis a case's review is read with. Every answer is a fact about the materialised tree: the symbols
 * come from the repository's own index, and a caller is a call site the repository's own masker left in code
 * rather than in a comment or a string. `requests` is what the panel asked, which is how a case can measure
 * a question that was never put.
 */
export async function analysisFor(dir, entry) {
  const api = await owners();
  const indexed = await indexWorkingTree(dir);
  const engine = entry.engine === "index" ? "index" : "lsp";
  const symbols = symbolTable(indexed, api, engine);
  const requests = [];
  const bridge = (request) => {
    const path = request.path;
    requests.push({ kind: request.kind, path, symbol: request.symbol });
    if (request.kind === "documentSymbol") {
      return { ok: true, engine, server: engine === "lsp" ? "corpus" : undefined,
        confidence: engine === "index" ? "heuristic" : undefined, symbols: symbols.get(path) || [] };
    }
    if (request.kind === "callers") {
      return { ok: true, engine, server: engine === "lsp" ? "corpus" : undefined,
        confidence: engine === "index" ? "heuristic" : undefined,
        symbol: request.symbol, locations: callSites(indexed, api, String(request.symbol || "")) };
    }
    return null;
  };
  return { bridge, requests, engine, indexed };
}

export function callerQueryCount(requests, path) {
  return requests.filter((r) => r.kind === "callers" && r.path === path).length;
}

export const CONTROL = {
  files: [
    { path: "src/hot.ts", before: "export function formatBytes(n) {\n  return n + ' B';\n}\n", after: "export function formatBytes(n) {\n  return n + ' bytes';\n}\n" },
    { path: "src/cold.ts", before: "export function onlyHere() { return 1; }\n", after: "export function onlyHere() { return 2; }\n" },
    { path: "src/gone.ts", before: "keep();\nremovedBehaviour();\ntail();\n", after: "keep();\ntail();\n" },
    { path: "test/cold.test.ts", before: "// old\n", after: "// a check of cold\n" },
  ],
  expectedOrder: ["src/hot.ts", "src/gone.ts", "src/cold.ts"],
  expectedReach: ["3", "·", "0"],
};

async function openReadingOrder(html, bridge) {
  const v = await loadViewer(html, { analysisBridge: bridge });
  v.document.dispatchEvent(new v.window.KeyboardEvent("keydown",
    { bubbles: true, code: "Digit5", key: "5", metaKey: true }));
  await v.settle(20);
  const deadline = Date.now() + 20000;
  while (v.window.readingBusy && Date.now() < deadline) await v.settle(10);
  await v.settle(20);
  return v;
}

export function readRows(v) {
  return v.$all("#quick-open-results .reading-result").map((row, index) => ({
    rank: index + 1,
    path: row.getAttribute("title").split(":")[0],
    reach: row.querySelector(".reading-reach").textContent,
    dataReach: row.dataset.reach,
    why: row.querySelector(".reading-why").textContent,
  }));
}

/** The known-present case, run before anything else. Returns the rows so a caller can assert on them. */
export async function controlRows() {
  const entry = {
    id: "control", engine: "lsp",
    files: CONTROL.files.map((file) => ({
      path: file.path,
      before: file.before.replace(/\n$/, "").split("\n"),
      after: file.after.replace(/\n$/, "").split("\n"),
    })),
  };
  const dir = materializeTemp(entry);
  try {
    const build = await buildReview(dir);
    // The stub of record for the control is the one reading-order.test.mjs documents: three callers of
    // formatBytes outside the change, one caller of onlyHere inside it. Taking those from the tree would
    // measure a different fixture than the one that test names.
    const SYMBOLS = {
      "src/hot.ts": [{ name: "formatBytes", lineIndex: 0, endLineIndex: 2, column: 16, symbolKind: "function" }],
      "src/cold.ts": [{ name: "onlyHere", lineIndex: 0, endLineIndex: 0, column: 16, symbolKind: "function" }],
      "src/gone.ts": [],
    };
    const CALLERS = { formatBytes: ["src/report.ts", "src/table.ts", "src/toolbar.ts"], onlyHere: ["src/hot.ts"] };
    const bridge = (request) => {
      if (request.kind === "documentSymbol") {
        return { ok: true, engine: "lsp", server: "control", symbols: SYMBOLS[request.path] || [] };
      }
      if (request.kind !== "callers") return null;
      return {
        ok: true, engine: "lsp", server: "control", symbol: request.symbol,
        locations: (CALLERS[request.symbol] || []).map((path, i) => ({ path, lineIndex: i, column: 0 })),
      };
    };
    const v = await openReadingOrder(build.html, bridge);
    const rows = readRows(v);
    v.close();
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function measureCase(entry) {
  const dir = materializeTemp(entry);
  try {
    const build = await buildReview(dir);
    if (entry.measure === "diffHtml") {
      return { id: entry.id, dir, diffHtml: await measureDiffHtml(entry, build, dir) };
    }
    const { bridge, requests } = await analysisFor(dir, entry);
    const v = await openReadingOrder(build.html, bridge);
    const rows = readRows(v);
    const changeRows = v.$all("#changes-panel .change-row").map((row) => row.dataset.file);
    v.close();
    return {
      id: entry.id,
      engine: entry.engine === "index" ? "index" : "lsp",
      rowCount: rows.length,
      rows,
      changedFilesInReview: changeRows,
      callerQueries: Object.fromEntries(entry.files
        .filter((file) => file.after !== undefined || file.deleted)
        .map((file) => [file.path, callerQueryCount(requests, file.path)])),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Whether a file is binary is not a sentence to be found in the page: src/diff.ts decides it, so the
// decision is read from dist/diff.js. Only "is the needle on screen" is asked of the page, and it is asked
// about the identifier alone — the painter splits a line into spans, so a longer substring would come back
// absent for a reason that has nothing to do with the escape.
async function measureDiffHtml(entry, build, dir) {
  const { readUnifiedDiff, parseUnifiedDiff } = await import(join(DIST, "diff.js"));
  const parsed = parseUnifiedDiff(readUnifiedDiff({
    staged: false, includeUntracked: true, context: 12, root: dir,
  }));
  const out = {};
  for (const file of entry.files) {
    if (!file.generate) continue;
    const token = /[A-Za-z_$][\w$]*/.exec(file.generate.needle)[0];
    const record = parsed.find((f) => f.displayPath === file.path);
    out[file.path] = {
      bytes: file.generate.bytes,
      token,
      tokenOnScreen: build.html.includes(token),
      calledBinary: Boolean(record?.binary),
      hunks: record ? record.hunks.length : 0,
      status: record?.status ?? "absent",
    };
  }
  return out;
}

