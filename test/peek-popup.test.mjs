import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeReviewHtml, cleanupFixtures } from "./helpers/fixture.mjs";
import { loadViewer } from "./helpers/dom.mjs";

const FILES = [
  { path: "src/util.ts", before: "", after: ["export function formatBytes(n: number) {", "  return n + 'B';", "}", ""].join("\n") },
  { path: "src/render.ts", before: "", after: ["import { formatBytes } from './util';", "", "export function renderRow(n: number) {", "  return formatBytes(n);", "}", ""].join("\n") },
];

let html;
before(async () => { ({ html } = await makeReviewHtml(FILES, { app: true })); });
after(cleanupFixtures);

async function openPeek(v) {
  v.window.openSemanticPeek("formatBytes", [
    { path: "src/render.ts", lineIndex: 3, column: 9, text: "  return formatBytes(n);" },
    { path: "src/util.ts", lineIndex: 0, column: 16, text: "export function formatBytes(n: number) {" },
  ], { ok: true, engine: "lsp", confidence: "semantic" }, "references");
  await v.settle(10);
}

function press(v, key) {
  const event = new v.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  return v.window.handleSemanticPeekKey(event);
}

test("the popup is a flat list of usages, and the vertical arrows walk it", async () => {
  const v = await loadViewer(html, { analysisBridge: () => null });
  await openPeek(v);
  const rows = () => Array.from(v.$all("#semantic-peek-results .semantic-peek-item"));
  assert.equal(rows().length, 2, "both usages are rows");
  assert.equal(rows()[0].classList.contains("active"), true, "the first row starts selected");

  assert.equal(press(v, "ArrowDown"), true, "the popup takes the down arrow");
  assert.equal(rows()[1].classList.contains("active"), true, "and the selection moves with it");
  v.close();
});

test("the horizontal arrows are not the popup's, so the list is the whole answer", async () => {
  const v = await loadViewer(html, { analysisBridge: () => null });
  await openPeek(v);

  assert.equal(press(v, "ArrowRight"), false, "the right arrow is not consumed here");
  assert.equal(press(v, "ArrowLeft"), false, "nor the left one");
  await v.settle(10);

  assert.equal(v.$all("#semantic-peek-results .semantic-peek-item").length, 2,
    "the usages are still the rows: there is no second shape for this popup to turn into");
  assert.equal(v.$("#semantic-peek").classList.contains("hidden"), false, "and the popup stayed open");
  v.close();
});

test("scrolling the code under the popup dismisses it; scrolling the popup's own list does not", async () => {
  const v = await loadViewer(html, { analysisBridge: () => null });
  await openPeek(v);
  const panel = v.$("#semantic-peek");
  assert.equal(panel.classList.contains("hidden"), false, "the popup is open");

  v.$("#semantic-peek-results").dispatchEvent(new v.window.Event("scroll"));
  assert.equal(panel.classList.contains("hidden"), false,
    "the list scrolls as the arrows walk it, and that is not the reader scrolling away");

  v.$("#source-body").dispatchEvent(new v.window.Event("scroll"));
  assert.equal(panel.classList.contains("hidden"), true,
    "the popup is anchored to a caret; once the code it points at moves, a popup pinned to the viewport is pointing nowhere");
  v.close();
});
