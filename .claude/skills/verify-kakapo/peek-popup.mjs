#!/usr/bin/env node
import { drive, makeRepo } from "./drive.mjs";

const repo = makeRepo("peek-popup");
repo.put("package.json", JSON.stringify({ name: "demo", private: true }));
repo.put("tsconfig.json", JSON.stringify({ compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "bundler" }, include: ["src"] }));
repo.put("src/util.ts", [
  "export function formatBytesForDisplay(bytes: number): string {",
  "  return `${bytes}B`;",
  "}",
  "",
  ...Array.from({ length: 220 }, (_, i) => `export const pad${i} = ${i};`),
  "",
].join("\n"));
repo.put("src/render.ts", [
  "import { formatBytesForDisplay } from './util';",
  "",
  "export function renderHttpResponseFileRow(size: number): string {",
  "  return formatBytesForDisplay(size);",
  "}",
  "",
  "export function renderImageCapabilityNote(size: number): string {",
  "  return formatBytesForDisplay(size) + ' image';",
  "}",
  "",
].join("\n"));
repo.put("src/page.ts", [
  "import { renderHttpResponseFileRow } from './render';",
  "",
  "export function renderResponsePage(size: number): string {",
  "  return renderHttpResponseFileRow(size);",
  "}",
  "",
].join("\n"));
repo.commit("initial");
repo.put("src/page.ts", [
  "import { renderHttpResponseFileRow } from './render';",
  "",
  "export function renderResponsePage(size: number): string {",
  "  return renderHttpResponseFileRow(size) + '!';",
  "}",
  "",
].join("\n"));

const rows = `document.querySelectorAll('#semantic-peek-results .semantic-peek-item').length`;
const hierarchyNames = `Array.from(document.querySelectorAll('#quick-open-results .structure-result .quick-open-name'))
  .map((n) => n.textContent.trim())`;

await drive("peek-popup", repo, async (page, h) => {
  await page.evaluate(`openSourceFile('src/util.ts')`);
  await h.until(`sourceOpenPath() === 'src/util.ts'`);
  await h.until(`document.querySelectorAll('#source-body .source-row').length > 0`);

  await page.evaluate(`setSourceCursor('src/util.ts', 0, 16, true, -1)`);
  await page.key("b", "KeyB", 66, 4);
  const opened = await h.until(`!document.getElementById('semantic-peek').classList.contains('hidden')`, 20000);
  h.control(Boolean(opened), "⌘B opens the usages popup on formatBytesForDisplay");
  const before = await page.evaluate(rows);
  h.control(before > 0, "and it is a flat list of usages", before + " rows");
  await h.shot("1-usages-flat-list");

  // The caller graph is gone; the popup has one shape, so the horizontal arrows change nothing here.
  await page.key("ArrowRight", "ArrowRight", 39, 0);
  await h.sleep(1200);
  const after = await page.evaluate(rows);
  h.check(after === before && await page.evaluate(`!document.getElementById('semantic-peek').classList.contains('hidden')`),
    "→ leaves the list exactly as it was: there is no second shape to branch into",
    before + " rows before, " + after + " after");
  h.absent(await page.evaluate(`document.querySelectorAll('#semantic-peek-results .semantic-peek-col, .semantic-peek-spine, .semantic-peek-wires').length`) === 0,
    "no column, spine or wire is drawn in the popup any more");
  await h.shot("2-right-arrow-changes-nothing");

  // "Who calls this" still has an owner, and it is the one that was always better at it.
  await page.key("Escape", "Escape", 27, 0);
  await page.evaluate(`setSourceCursor('src/util.ts', 0, 16, true, -1)`);
  await page.key("y", "KeyY", 89, 12);
  const tree = await h.until(`${hierarchyNames}.length > 0`, 25000);
  const names = await page.evaluate(hierarchyNames);
  h.check(Boolean(tree) && names.some((n) => n.includes("renderHttpResponseFileRow")),
    "⌘⇧Y answers the callers question in a tree, to any depth", JSON.stringify(names));
  h.check(await page.evaluate(`document.querySelectorAll('#quick-open-results .hierarchy-twisty').length`) > 0,
    "and each row carries the twisty that opens the next level");
  await h.shot("3-call-hierarchy-owns-the-question");

  // The popup is still anchored to the caret it was opened at.
  await page.key("Escape", "Escape", 27, 0);
  await page.evaluate(`setSourceCursor('src/util.ts', 0, 16, true, -1)`);
  await page.key("b", "KeyB", 66, 4);
  await h.until(`!document.getElementById('semantic-peek').classList.contains('hidden')`, 20000);
  const moved = await page.evaluate(`(() => { const b = document.getElementById('source-body'); const was = b.scrollTop; b.scrollTop = was + 400; return b.scrollTop !== was; })()`);
  h.check(moved, "the file is long enough that the reader can scroll away from the caret");
  const gone = await h.until(`document.getElementById('semantic-peek').classList.contains('hidden')`, 3000);
  h.check(Boolean(gone), "scrolling the code closes the popup instead of leaving it pinned over another line");
  await h.shot("4-scrolled-away");
});
