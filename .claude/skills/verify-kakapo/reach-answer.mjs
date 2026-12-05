#!/usr/bin/env node
// A server that cannot place a symbol is not a server saying "no callers".
//
// `⌘5` ranks a changed file by how far it reaches out of the change, and the number it ranks by comes from
// a call hierarchy. `prepareCallHierarchy` answers with no item at all when the server has no symbol at
// that position — most often because the file is not in its project — and reading that as an empty caller
// list makes the panel print "nothing in this project calls it" about a function called from the file next
// door. In this repository that is not an edge case: `tsconfig.json` includes `src/**/*.ts`, so every one
// of the 36,000 lines under `src/viewer` is outside the server's project.
//
// The fixture is that shape in miniature: a `.ts` file the server does own, and two `.js` files it does
// not, where one plainly calls the other. The run asserts the known-present case first — the TypeScript
// function's callers ARE found — so that the claim about the JavaScript one means something.
import { drive, makeRepo } from "./drive.mjs";

const repo = makeRepo("reach-answer");
repo.put("package.json", JSON.stringify({ name: "reach", private: true }, null, 2));
repo.put("tsconfig.json", JSON.stringify({ include: ["src/**/*.ts"], compilerOptions: { module: "nodenext", target: "es2022" } }, null, 2));
repo.put("src/owned.ts", [
  "export function ownedHelper(value: number): number {",
  "  return value + 1;",
  "}",
  "",
].join("\n"));
repo.put("src/uses-owned.ts", [
  "import { ownedHelper } from './owned.js';",
  "",
  "export function usesOwned(): number {",
  "  return ownedHelper(1);",
  "}",
  "",
].join("\n"));
repo.put("src/viewer/10-helper.js", [
  "function viewerHelper(value) {",
  "  return value + 1;",
  "}",
  "",
].join("\n"));
repo.put("src/viewer/20-caller.js", [
  "function viewerCaller(value) {",
  "  return viewerHelper(value) + 1;",
  "}",
  "",
].join("\n"));
repo.commit("initial");

// The change under review touches both the owned function and the one outside the server's project.
repo.put("src/owned.ts", [
  "export function ownedHelper(value: number): number {",
  "  return value + 2;",
  "}",
  "",
].join("\n"));
repo.put("src/viewer/10-helper.js", [
  "function viewerHelper(value) {",
  "  return value + 2;",
  "}",
  "",
].join("\n"));

const READING = `(async () => {
  openReadingOrder();
  const deadline = Date.now() + 90000;
  while (readingBusy && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
  const rows = visibleReadingRows('').map((row) => ({
    path: row.path, symbol: row.symbol, callers: row.callers, outside: row.outside,
    answered: row.answered, heuristic: row.heuristic, reason: readingReason(row),
  }));
  closeQuickOpen();
  return rows;
})()`;

await drive("reach-answer", repo, async (page, h) => {
  await h.until(`document.querySelectorAll('.d2h-file-wrapper').length >= 2`, 60000);
  const rows = await page.evaluate(READING);
  h.check(Array.isArray(rows) && rows.length >= 2, "⌘5 ranked both changed files", JSON.stringify(rows.map((row) => row.path)));

  const owned = rows.find((row) => row.path === "src/owned.ts");
  const viewer = rows.find((row) => row.path === "src/viewer/10-helper.js");

  // The control. `ownedHelper` is inside the server's project and is called from `src/uses-owned.ts`,
  // which this change does not touch, so the reach signal has to be alive before its absence elsewhere
  // can be read as anything at all.
  h.control(Boolean(owned) && owned.outside >= 1,
    "a changed function the server owns reports the caller outside the change",
    owned ? `${owned.symbol}: outside ${owned.outside} of ${owned.callers} — ${owned.reason}` : "no row");

  h.check(Boolean(viewer), "the file outside the server's project is ranked at all", viewer ? viewer.path : "no row");
  if (viewer) {
    h.check(viewer.outside >= 1 || viewer.heuristic,
      "a function the server's project does not contain is not reported as having no callers",
      `${viewer.symbol}: outside ${viewer.outside} of ${viewer.callers}, heuristic ${viewer.heuristic} — ${viewer.reason}`);
  }
  await h.shot("reading-order");
});
