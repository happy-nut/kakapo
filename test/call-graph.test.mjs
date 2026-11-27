import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProjectAnalysis } from "../dist/analysis.js";
import { resolveLanguageServer } from "../dist/lsp.js";

let project = null;

const SOURCES = {
  "tsconfig.json": JSON.stringify({
    compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "bundler" },
    include: ["src"],
  }),
  "src/store.ts": [
    "export class Store {",
    "  private total = 0;",
    "",
    "  run(): number {",
    "",
    "    return this.bump();",
    "  }",
    "",
    "  bump(): number {",
    "    this.total += 1;",
    "    return this.total;",
    "  }",
    "}",
    "",
  ].join("\n"),
};

before(() => {
  const root = mkdtempSync(join(tmpdir(), "kakapo-call-graph-"));
  for (const [path, content] of Object.entries(SOURCES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  if (!resolveLanguageServer(root, "src/store.ts")) {
    rmSync(root, { recursive: true, force: true });
    return;
  }
  project = { root, analysis: new ProjectAnalysis(root, { files: [{ path: "src/store.ts", content: SOURCES["src/store.ts"] }] }) };
});

after(async () => {
  if (!project) return;
  await project.analysis.dispose?.();
  rmSync(project.root, { recursive: true, force: true });
  project = null;
});

test("a name asked at its declaration's start column still finds its callers", async (t) => {
  if (!project) { t.skip("no TypeScript language server installed"); return; }
  // documentSymbol answered in the legacy SymbolInformation shape carries no selectionRange, so the column
  // it reports is where the declaration begins and not where the name is. Column 2 on `  bump(): number {`
  // is the `b`; column 0 is the indentation. Both have to answer, or a panel that feeds a symbol list back
  // into this question gets an empty list and reports it as "nothing calls this". Placing the caret costs one
  // read of the file per question — 0.20 ms for a 56 KiB source, 0.59 ms for 179 KiB, 3.2 ms for 1 MiB on
  // this machine — against a server round trip of tens to hundreds of milliseconds, so it is paid always
  // rather than guessed at.
  const onName = await project.analysis.query({ kind: "callers", path: "src/store.ts", line: 8, column: 2, symbol: "bump" });
  const names = (onName.locations ?? []).map((l) => l.name);
  assert.ok(names.some((name) => String(name).startsWith("run")),
    `presence first: asked on the name, the server answers ${JSON.stringify(names)}`);

  const atDeclarationStart = await project.analysis.query({ kind: "callers", path: "src/store.ts", line: 8, column: 0, symbol: "bump" });
  assert.deepEqual((atDeclarationStart.locations ?? []).map((l) => l.name), names,
    "and asked at the column a document symbol would have reported, it answers exactly the same");
  assert.equal(atDeclarationStart.engine, onName.engine, "with the same engine, not by falling back to the index");
});

test("a caller carries the call sites inside it, which are not its declaration line", async (t) => {
  if (!project) { t.skip("no TypeScript language server installed"); return; }
  const callers = await project.analysis.query({ kind: "callers", path: "src/store.ts", line: 8, column: 2, symbol: "bump" });
  assert.equal(callers.engine, "lsp", callers.fallbackReason ?? "");

  const run = callers.locations.find((item) => String(item.name || "").startsWith("run"));
  assert.ok(run, `run() is a caller of bump() (got ${JSON.stringify(callers.locations.map((l) => l.name))})`);
  assert.equal(run.lineIndex, 3, "the row still points at the caller's own declaration, which is what names it");

  assert.ok(Array.isArray(run.callSites) && run.callSites.length, "and it carries where inside run() the call is");
  assert.deepEqual(run.callSites.map((site) => site.lineIndex), [5],
    "`return this.bump();` is two lines below `run(): number {`, so Enter must not land on the declaration");
});
