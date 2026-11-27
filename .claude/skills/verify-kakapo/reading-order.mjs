#!/usr/bin/env node
// Drives ⌘5 against a real review with a real language server answering the callers question, because the
// jsdom test stubs that answer. What is being checked here is the thing a stub cannot show: that the panel's
// ranking survives the real documentSymbol/callHierarchy round trip, and that the file whose callers this
// change leaves alone really does come out on top of the file whose test came along with it.
import { drive, makeRepo } from "./drive.mjs";

const repo = makeRepo("reading-order");
repo.put("package.json", JSON.stringify({ name: "demo", private: true }));
repo.put("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "bundler" }, include: ["src", "test"] }));

repo.put("src/util.ts", [
  "export function formatBytesForDisplay(bytes: number): string {",
  "  return `${bytes}B`;",
  "}",
  "",
].join("\n"));
repo.put("src/render.ts", [
  "import { formatBytesForDisplay } from './util';",
  "",
  "export function renderRow(size: number): string {",
  "  return formatBytesForDisplay(size);",
  "}",
  "",
  "export function renderNote(size: number): string {",
  "  return formatBytesForDisplay(size) + ' note';",
  "}",
  "",
].join("\n"));
repo.put("src/page.ts", [
  "import { formatBytesForDisplay } from './util';",
  "",
  "export function renderPage(size: number): string {",
  "  return formatBytesForDisplay(size) + '!';",
  "}",
  "",
].join("\n"));
repo.put("src/removed.ts", [
  "export function keepThis(): number {",
  "  return 1;",
  "}",
  "",
  "export function retiredBehaviour(): number {",
  "  return 2;",
  "}",
  "",
].join("\n"));
repo.put("src/guarded.ts", [
  "export function guardedThing(): number {",
  "  return 1;",
  "}",
  "",
].join("\n"));
repo.put("test/guarded.test.ts", [
  "import { guardedThing } from '../src/guarded';",
  "",
  "export const checked = guardedThing() === 1;",
  "",
].join("\n"));
repo.commit("initial");

// The change. util.ts edits the declaration three untouched call sites depend on; removed.ts drops a whole
// function with nothing put back; guarded.ts changes with its own test.
repo.put("src/util.ts", [
  "export function formatBytesForDisplay(bytes: number): string {",
  "  return `${bytes} bytes`;",
  "}",
  "",
].join("\n"));
repo.put("src/removed.ts", [
  "export function keepThis(): number {",
  "  return 1;",
  "}",
  "",
].join("\n"));
repo.put("src/guarded.ts", [
  "export function guardedThing(): number {",
  "  return 2;",
  "}",
  "",
].join("\n"));
repo.put("test/guarded.test.ts", [
  "import { guardedThing } from '../src/guarded';",
  "",
  "export const checked = guardedThing() === 2;",
  "",
].join("\n"));

const rowPaths = `Array.from(document.querySelectorAll('#quick-open-results .reading-result'))
  .map((r) => r.getAttribute('title').split(':')[0])`;
const rowWhy = `Array.from(document.querySelectorAll('#quick-open-results .reading-result .reading-why'))
  .map((n) => n.textContent.trim())`;
const rowReach = `Array.from(document.querySelectorAll('#quick-open-results .reading-result .reading-reach'))
  .map((n) => n.textContent.trim())`;

await drive("reading-order", repo, async (page, h) => {
  // A file has to be open for the language server to have been started at all.
  await page.evaluate(`openSourceFile('src/util.ts')`);
  await h.until(`sourceOpenPath() === 'src/util.ts'`);
  await h.until(`document.querySelectorAll('#source-body .source-row').length > 0`);

  // Asked once the analysis can answer. Asked earlier the rows say "nobody has answered who calls it yet",
  // which is the honest answer and is checked in test/reading-order.test.mjs where the clock is not a bet.
  await h.until(`document.getElementById('analysis-status').dataset.phase === 'ready'`, 90000);

  await page.key("5", "Digit5", 53, 4);
  const opened = await h.until(`!document.getElementById('quick-open').classList.contains('hidden')
    && quickMode === 'reading'`, 20000);
  h.control(Boolean(opened), "⌘5 opens the reading order");
  const settled = await h.until(`readingBusy === false`, 60000);
  h.control(Boolean(settled), "and the scan finishes rather than hanging on the language server");

  const paths = await page.evaluate(rowPaths);
  const why = await page.evaluate(rowWhy);
  const reach = await page.evaluate(rowReach);
  h.control(paths.length === 3, "three changed production files are rows", JSON.stringify(paths));
  await h.shot("1-reading-order");

  h.check(paths[0] === "src/util.ts",
    "the file whose callers this change leaves untouched is read first", JSON.stringify(paths));
  h.check(Number(reach[0]) >= 3,
    "and its leading number is the callers a real language server found outside the change",
    JSON.stringify(reach));
  h.check(/formatBytesForDisplay/.test(why[0] || ""),
    "the row names the declaration that reaches out", JSON.stringify(why[0]));

  const removedRow = why[paths.indexOf("src/removed.ts")] || "";
  h.check(/nothing put back/.test(removedRow),
    "the file that dropped a function is ranked on what it removed", JSON.stringify(removedRow));
  h.absent(!/nothing put back/.test(why[paths.indexOf("src/util.ts")] || ""),
    "and the file that merely edited a line is not called a removal, though it deleted one",
    JSON.stringify(why[paths.indexOf("src/util.ts")]));

  const guardedRow = why[paths.indexOf("src/guarded.ts")] || "";
  h.check(/guarded\.test\.ts/.test(guardedRow),
    "the file whose test came along says which test that was", JSON.stringify(guardedRow));
  h.check(paths[paths.length - 1] === "src/guarded.ts",
    "so it is read last", JSON.stringify(paths));

  // Presence first: the changed test is in this review, and it is still not a row.
  h.control(await page.evaluate(`!!document.querySelector('.change-row[data-file="test/guarded.test.ts"]')`),
    "the review really does carry the changed test");
  h.absent(!paths.includes("test/guarded.test.ts"),
    "a test file is what the rows are measured against, not a row");
  await h.shot("2-why-each-row");

  // The same rows in Korean. A reason is composed from several keys and a count, so a key that never got a
  // Korean twin shows up here as an English clause in a Korean row rather than as a failing test.
  await page.evaluate(`(() => { locale = 'ko'; applyI18n(); renderReadingResults(''); })()`);
  await h.until(`document.getElementById('quick-open-mode').textContent.indexOf('\uc77d\uae30') >= 0`, 5000);
  const korean = await page.evaluate(rowWhy);
  h.check(korean.every((line) => !/callers|changed test|removed with/.test(line)),
    "every clause of every reason has a Korean twin", JSON.stringify(korean));
  await h.shot("4-korean");
  await page.evaluate(`(() => { locale = 'en'; applyI18n(); renderReadingResults(''); })()`);

  // The row is a way into the code, not a summary of it. The first row is whatever the ranking chose, so
  // this reads the path off the row rather than assuming which file won.
  const first = paths[0];
  await page.evaluate(`quickActive = 0; renderQuickOpenResults()`);
  await page.key("Enter", "Enter", 13, 0);
  const landed = await h.until(`sourceOpenPath() === ${JSON.stringify(first)}
    && document.getElementById('quick-open').classList.contains('hidden')`, 20000);
  h.check(Boolean(landed), "Enter closes the panel and lands in the file the first row named", first);
  await h.shot("3-landed-in-the-code");
});
