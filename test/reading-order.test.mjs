import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeReviewHtml, cleanupFixtures } from "./helpers/fixture.mjs";
import { loadViewer } from "./helpers/dom.mjs";

const HOT = "src/hot.ts";
const COLD = "src/cold.ts";
const GONE = "src/gone.ts";
const COLD_TEST = "test/cold.test.ts";

let html;
before(async () => {
  ({ html } = await makeReviewHtml([
    { path: HOT, before: "export function formatBytes(n) {\n  return n + ' B';\n}\n", after: "export function formatBytes(n) {\n  return n + ' bytes';\n}\n" },
    { path: COLD, before: "export function onlyHere() { return 1; }\n", after: "export function onlyHere() { return 2; }\n" },
    { path: GONE, before: "keep();\nremovedBehaviour();\ntail();\n", after: "keep();\ntail();\n" },
    { path: COLD_TEST, before: "// old\n", after: "// a check of cold\n" },
  ], { app: true }));
});
after(cleanupFixtures);

// The stub answers the two questions the panel asks and nothing else. formatBytes is called from three files
// this review never touches; onlyHere is called only from a file it does touch. Those two answers are the
// whole difference between the top row and the bottom one.
const SYMBOLS = {
  [HOT]: [{ name: "formatBytes", lineIndex: 0, endLineIndex: 2, column: 16, symbolKind: "function" }],
  [COLD]: [{ name: "onlyHere", lineIndex: 0, endLineIndex: 0, column: 16, symbolKind: "function" }],
  [GONE]: [],
};
const CALLERS = {
  formatBytes: ["src/report.ts", "src/table.ts", "src/toolbar.ts"],
  onlyHere: [HOT],
};

function bridge(request) {
  if (request.kind === "documentSymbol") {
    return { ok: true, engine: "lsp", server: "stub", symbols: SYMBOLS[request.path] || [] };
  }
  if (request.kind === "callers") {
    const paths = CALLERS[request.symbol] || [];
    return {
      ok: true,
      engine: "lsp",
      server: "stub",
      symbol: request.symbol,
      locations: paths.map((path, i) => ({ path, lineIndex: i, column: 0, name: request.symbol, text: `  ${request.symbol}(n)` })),
    };
  }
  return null;
}

async function openPanel(v) {
  v.document.dispatchEvent(new v.window.KeyboardEvent("keydown",
    { bubbles: true, code: "Digit5", key: "5", metaKey: true }));
  await v.settle(20);
  const deadline = Date.now() + 4000;
  while (v.window.readingBusy && Date.now() < deadline) await v.settle(10);
  await v.settle(20);
}

const rows = (v) => v.$all("#quick-open-results .reading-result");
const paths = (v) => rows(v).map((row) => row.getAttribute("title").split(":")[0]);
const why = (v) => rows(v).map((row) => row.querySelector(".reading-why").textContent);
const reach = (v) => rows(v).map((row) => row.querySelector(".reading-reach").textContent);

test("⌘5 ranks the changed production files by how far the change reaches out of itself", async () => {
  const v = await loadViewer(html, { analysisBridge: bridge });
  await openPanel(v);

  assert.equal(v.$("#quick-open").classList.contains("hidden"), false, "the panel is up");
  assert.equal(v.$("#quick-open-mode").textContent, "Reading order", "and it says which list this is");

  assert.deepEqual(paths(v), [HOT, GONE, COLD],
    "the file whose caller list leaves three callers untouched is read first; the guarded one is read last");
  assert.deepEqual(reach(v), ["3", "\u00b7", "0"],
    "the leading number is how many callers this change does not touch; the deletion-only file has no changed "
    + "declaration to ask about, so it shows a dot rather than a zero it never earned");

  assert.match(why(v)[0], /formatBytes: 3 of 3 callers outside this change/,
    "the top row says which symbol reaches out and how far");
  assert.match(why(v)[0], /no changed test names this file/, "and that nothing in this review guards it");
  assert.match(why(v)[1], /1 line removed with nothing put back/,
    "a deletion-only change is ranked on what it removed, which the added-line reader alone cannot see");
  assert.doesNotMatch(why(v)[0], /removed with nothing put back/,
    "and editing a line is not a removal, though it deletes one: every row said otherwise until the "
    + "deletions were paired against the additions at the same gap");
  assert.match(why(v)[2], /onlyHere: all 1 caller changed with it/,
    "a symbol whose only caller moved with it is not a place to start");
  assert.match(why(v)[2], /cold\.test\.ts changed with it/, "and it names the test that came along");
  v.close();
});

test("a changed test is not a row, and the review it came from really did change one", async () => {
  const v = await loadViewer(html, { analysisBridge: bridge });
  await openPanel(v);

  // Presence first: without this the absence below is also what an empty review would look like.
  assert.ok(v.$(`.change-row[data-file="${COLD_TEST}"]`), "the review really does carry the changed test");
  assert.ok(v.$(`.change-row[data-file="${COLD_TEST}"]`).classList.contains("is-test-file"),
    "and the tree classifies it as test code, which is the classification this panel reads");
  assert.ok(!paths(v).includes(COLD_TEST), "so it is not somewhere to start reading — it is the guard");
  assert.equal(rows(v).length, 3, "three production files changed, three rows");
  v.close();
});

test("a one-letter file name is not guarded by every test that happens to contain the letter", async () => {
  const { html: short } = await makeReviewHtml([
    { path: "src/a.ts", before: "export const a = 1;\n", after: "export const a = 2;\n" },
    { path: "test/zzz.test.ts", before: "// old\n", after: "// new\n" },
  ], { app: true });
  const v = await loadViewer(short, { analysisBridge: () => null });
  await openPanel(v);

  // Presence first: the matcher does find a real pairing, so an unguarded verdict below means what it says.
  const { html: paired } = await makeReviewHtml([
    { path: "src/a.ts", before: "export const a = 1;\n", after: "export const a = 2;\n" },
    { path: "test/a.test.ts", before: "// old\n", after: "// new\n" },
  ], { app: true });
  const w = await loadViewer(paired, { analysisBridge: () => null });
  await openPanel(w);
  assert.match(why(w)[0], /a\.test\.ts changed with it/, "test/a.test.ts guards src/a.ts");

  assert.match(why(v)[0], /no changed test names this file/,
    "but test/zzz.test.ts does not, though its name contains an 'a' — matched on the substring, every "
    + "short-named file in the tree would have looked guarded and the signal would have been dead");
  v.close();
  w.close();
});

test("prose is left out, because every reason this panel can give about a README is true of all prose", async () => {
  const { html: docs } = await makeReviewHtml([
    { path: "src/a.ts", before: "export const a = 1;\n", after: "export const a = 2;\n" },
    { path: "README.md", before: "# old\n", after: "# new\n" },
    { path: "docs/guide.txt", before: "old\n", after: "new\n" },
  ], { app: true });
  const v = await loadViewer(docs, { analysisBridge: () => null });
  await openPanel(v);

  // Presence first: both documents are in this review, and neither is classified as test or generated —
  // so if they were being filtered by scope rather than by being prose, they would be rows.
  assert.ok(v.$('.change-row[data-file="README.md"]'), "the review carries the changed README");
  assert.ok(v.$('.change-row[data-file="docs/guide.txt"]'), "and the changed note");
  assert.ok(!v.$('.change-row[data-file="README.md"]').classList.contains("is-test-file"),
    "which the tree does not call test code");

  assert.deepEqual(paths(v), ["src/a.ts"], "only the code is somewhere to start reading");
  v.close();
});

test("the filter narrows to a file or a symbol, and the order survives it", async () => {
  const v = await loadViewer(html, { analysisBridge: bridge });
  await openPanel(v);

  v.$("#quick-open-input").value = "formatBytes";
  v.window.renderQuickOpenResults();
  await v.settle(20);
  assert.deepEqual(paths(v), [HOT], "a symbol name finds the row that names it");

  v.$("#quick-open-input").value = "src/";
  v.window.renderQuickOpenResults();
  await v.settle(20);
  assert.deepEqual(paths(v), [HOT, GONE, COLD], "a path fragment keeps every match, still worst-first");
  v.close();
});

test("a question nobody answered is not an answer of none", async () => {
  // Found in the real app, not here: a callers query asked while the index is still building comes back
  // null, and the first version of this panel wrote that down as zero callers — a badge reading 0 and a row
  // whose reason said nothing at all about the symbol it had just found.
  const v = await loadViewer(html, {
    analysisBridge: (request) => request.kind === "documentSymbol"
      ? { ok: true, engine: "lsp", server: "stub", symbols: SYMBOLS[request.path] || [] }
      : null,
  });
  await openPanel(v);

  const hot = rows(v).findIndex((row) => row.getAttribute("title").startsWith(HOT));
  assert.ok(hot >= 0, "presence first: the file with a changed declaration is still a row");
  assert.match(why(v)[hot], /formatBytes: nobody has answered who calls it yet/,
    "the row names the symbol it found and says the question is unanswered");
  assert.equal(reach(v)[hot], "\u00b7", "and shows a dot rather than a zero it did not earn");
  assert.equal(rows(v)[hot].dataset.reach, "unknown", "the row is marked unknown, not contained");

  // The same shape with an answer of none is a different sentence, which is the whole point of the pair.
  const w = await loadViewer(html, {
    analysisBridge: (request) => request.kind === "documentSymbol"
      ? { ok: true, engine: "lsp", server: "stub", symbols: SYMBOLS[request.path] || [] }
      : { ok: true, engine: "lsp", server: "stub", symbol: request.symbol, locations: [] },
  });
  await openPanel(w);
  const hotw = rows(w).findIndex((row) => row.getAttribute("title").startsWith(HOT));
  assert.match(why(w)[hotw], /formatBytes: nothing in this project calls it/,
    "answered with none says nothing calls it");
  assert.equal(reach(w)[hotw], "0", "and that zero is one the panel was told");
  v.close();
  w.close();
});

test("the question is asked again when the analysis says it can answer", async () => {
  let answering = false;
  const v = await loadViewer(html, {
    analysisBridge: (request) => {
      if (request.kind === "documentSymbol") {
        return { ok: true, engine: "lsp", server: "stub", symbols: SYMBOLS[request.path] || [] };
      }
      if (request.kind !== "callers") return null;
      if (!answering) return null;
      return bridge(request);
    },
    analysisStatus: { generation: 0, phase: "indexing", updatedAt: new Date(0).toISOString() },
  });
  await openPanel(v);

  const hot = () => rows(v).findIndex((row) => row.getAttribute("title").startsWith(HOT));
  assert.match(why(v)[hot()], /nobody has answered/, "while the index is building the row says so");

  // What the window already does for its other guesses: the server can answer now, so ask again.
  answering = true;
  v.window.refreshReadingOrder();
  const deadline = Date.now() + 4000;
  while (v.window.readingBusy && Date.now() < deadline) await v.settle(10);
  await v.settle(20);

  assert.match(why(v)[hot()], /formatBytes: 3 of 3 callers outside this change/,
    "and the guess is withdrawn for the real answer rather than waiting for the reader to reopen the panel");
  assert.equal(reach(v)[hot()], "3", "the badge carries the answer it was finally given");
  v.close();
});

test("a file whose structure the server could not give yet is asked again too", async () => {
  // The other half of a cold server: documentSymbol comes back empty, so the row has no symbol at all
  // rather than an unanswered one. Asked only about rows that already found a symbol, this row would keep
  // its silence for the life of the window.
  let structured = false;
  const v = await loadViewer(html, {
    analysisBridge: (request) => {
      if (request.kind === "documentSymbol") {
        return { ok: true, engine: "lsp", server: "stub", symbols: structured ? (SYMBOLS[request.path] || []) : [] };
      }
      return request.kind === "callers" ? bridge(request) : null;
    },
  });
  await openPanel(v);

  const hot = () => rows(v).findIndex((row) => row.getAttribute("title").startsWith(HOT));
  assert.doesNotMatch(why(v)[hot()], /formatBytes/, "presence first: with no structure the row names no symbol");

  structured = true;
  v.window.refreshReadingOrder();
  const deadline = Date.now() + 4000;
  while (v.window.readingBusy && Date.now() < deadline) await v.settle(10);
  await v.settle(20);

  assert.match(why(v)[hot()], /formatBytes: 3 of 3 callers outside this change/,
    "once the server can describe the file, the row gets the reach it was always owed");
  v.close();
});

test("with no answer about callers the panel still ranks what it can, and says the index answered", async () => {
  const v = await loadViewer(html, {
    analysisBridge: (request) => request.kind === "documentSymbol"
      ? { ok: true, engine: "index", confidence: "heuristic", symbols: SYMBOLS[request.path] || [] }
      : request.kind === "callers"
        ? { ok: true, engine: "index", confidence: "heuristic", symbol: request.symbol, locations: [] }
        : null,
  });
  await openPanel(v);

  assert.equal(rows(v).length, 3, "every changed production file is still a row");
  assert.deepEqual(reach(v), ["\u00b7", "0", "0"],
    "the two files with a changed declaration were answered with none; the third had nothing to ask about");
  assert.match(v.$("#quick-open-filter").textContent, /name index, not a language server/,
    "and the chip says the counts are a guess, because a heuristic count read as semantic is worse than none");
  v.close();
});
