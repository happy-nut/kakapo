// The arithmetic of "what did the reader look at", checked where nothing lays out.
//
// jsdom gives every element a zero-height rectangle, so every geometric assertion about this slice passes
// here for the wrong reason — which is why the three functions that decide anything take their numbers as
// arguments. The geometry itself is measured in the real app by `npm run review:bench`.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeReviewHtml, cleanupFixtures } from "./helpers/fixture.mjs";
import { loadViewer } from "./helpers/dom.mjs";

let viewer;
before(async () => {
  const { html } = await makeReviewHtml([
    { path: "src/a.ts", before: "export const a = 1;\n", after: "export const a = 2;\n" },
    { path: "src/b.ts", before: "export const b = 1;\nkeep();\n", after: "export const b = 2;\nkeep();\n" },
  ], { app: true });
  viewer = await loadViewer(html);
});
after(cleanupFixtures);

// Anything read back out of the viewer lives in jsdom's realm, and `assert.deepEqual` compares prototypes:
// two structurally identical arrays fail with "same structure but not reference-equal". Normalising through
// JSON is how this repository's other jsdom tests get past it.
const plain = (value) => JSON.parse(JSON.stringify(value));

const rowsAt = (spec) => spec.map(([line, top, bottom]) => ({ key: `src/a.ts:${line}`, line, top, bottom }));
const runOf = (...lines) => ({ firstLine: lines[0], lastLine: lines[lines.length - 1], lines });

test("a row inside the viewport is marked, and one below it is not", () => {
  const { attentionMark } = viewer.window;
  const rows = rowsAt([[1, 0, 20], [2, 20, 40], [9, 900, 920]]);
  const seen = {};
  // The control: this run has to mark something before any claim that it left something unmarked.
  assert.equal(attentionMark(rows, 0, 100, 250, 250, seen), 2, "the two rows in the first hundred pixels were not marked");
  assert.deepEqual(plain(Object.keys(seen)), ["src/a.ts:1", "src/a.ts:2"]);
  assert.equal(seen["src/a.ts:1"].dwellMs, 250);
  assert.equal(seen["src/a.ts:1"].firstSeenMs, 250);
});

test("a row straddling the top of the viewport is marked, not skipped past", () => {
  // The binary search lands on the first row whose bottom is at or below the viewport top; written against
  // `top` instead it would skip the row the reader is half-way through.
  const { attentionMark } = viewer.window;
  const seen = {};
  assert.equal(attentionMark(rowsAt([[1, 0, 20], [2, 20, 40], [3, 40, 60]]), 30, 50, 100, 100, seen), 2);
  assert.deepEqual(plain(Object.keys(seen)).sort(), ["src/a.ts:2", "src/a.ts:3"]);
});

test("dwell accumulates across samples and the first sighting is kept", () => {
  const { attentionMark } = viewer.window;
  const rows = rowsAt([[1, 0, 20]]);
  const seen = {};
  attentionMark(rows, 0, 100, 100, 100, seen);
  attentionMark(rows, 0, 100, 100, 400, seen);
  assert.equal(seen["src/a.ts:1"].dwellMs, 200);
  assert.equal(seen["src/a.ts:1"].firstSeenMs, 100, "a second sighting overwrote the first");
});

test("consecutive changed lines are one hunk, and a real gap starts another", () => {
  const { attentionRuns } = viewer.window;
  // A modified pair leaves one unchanged line between two changed ones more often than it means the reader
  // has moved on, so a gap of one or two stays in the run and a gap of three does not.
  assert.deepEqual(plain(attentionRuns([1, 2, 3]).map((run) => [run.firstLine, run.lastLine])), [[1, 3]]);
  assert.deepEqual(plain(attentionRuns([1, 3, 5]).map((run) => [run.firstLine, run.lastLine])), [[1, 5]]);
  assert.deepEqual(plain(attentionRuns([1, 2, 9, 10]).map((run) => [run.firstLine, run.lastLine])), [[1, 2], [9, 10]]);
  assert.deepEqual(plain(attentionRuns([])), []);
});

test("scrolled past, never reached, and never laid out are three different answers", () => {
  const { attentionMark, attentionVerdict } = viewer.window;
  const path = "src/a.ts";
  const rows = rowsAt([[1, 0, 20], [5, 500, 520], [9, 5000, 5020]]);
  const seen = {};
  const tops = {};
  rows.forEach((row) => { tops[row.key] = row.bottom; });
  attentionMark(rows, 0, 100, 400, 400, seen);            // read the first run
  const runs = [runOf(1), runOf(5), runOf(9), runOf(40)];  // the last one is in a file never opened
  const verdict = attentionVerdict(path, runs, seen, 1000, tops, 150);
  assert.deepEqual(plain(verdict.map((run) => run.seen)), [true, false, false, false]);
  assert.deepEqual(plain(verdict.map((run) => run.passed)), [false, true, false, false],
    "the run above the furthest reach was scrolled past; the one below it was never reached; the one with no geometry was never laid out");
  assert.deepEqual(plain(verdict.map((run) => run.reached)), [true, true, false, false]);
  assert.deepEqual(plain(verdict.map((run) => run.laidOut)), [true, true, true, false]);
  assert.equal(verdict[0].dwellMs, 400);
});

test("a glimpse shorter than the dwell floor does not count as read", () => {
  const { attentionMark, attentionVerdict } = viewer.window;
  const rows = rowsAt([[1, 0, 20]]);
  const seen = {};
  const tops = { "src/a.ts:1": 20 };
  attentionMark(rows, 0, 100, 40, 40, seen);
  const [run] = attentionVerdict("src/a.ts", [runOf(1)], seen, 1000, tops, 150);
  assert.equal(run.seenLines, 1, "the line was on screen");
  assert.equal(run.seen, false, "40ms on screen is a hunk flying past, not a hunk read");
  assert.equal(run.passed, true);
});

test("the denominator is the whole change set, including a file nobody opened", () => {
  const { attentionStart, attentionReport, attentionStop, attentionChangedLines } = viewer.window;
  const changed = attentionChangedLines();
  // The control: the fixture changed two files, and both have to be in the denominator before an absence
  // in the report means anything.
  assert.deepEqual(plain(Object.keys(changed)).sort(), ["src/a.ts", "src/b.ts"]);
  assert.equal(attentionStart({ dwellFloorMs: 0 }), true);
  const report = attentionReport();
  assert.equal(report.totals.files, 2);
  assert.equal(report.totals.changedLines, Object.values(changed).reduce((sum, lines) => sum + lines.length, 0));
  assert.ok(report.totals.filesNeverShown >= 1, "the diff lays out one file at a time, so at least one of two was never shown");
  assert.equal(attentionStop(), true);
});

test("it is off until it is started, and starting it leaves nothing behind when stopped", () => {
  const { attentionReport, attentionStart, attentionStop } = viewer.window;
  assert.equal(attentionReport(), null, "a report before any start means state was kept while off");
  assert.equal(attentionStart(), true);
  assert.ok(attentionReport());
  assert.equal(attentionStop(), true);
  assert.equal(attentionReport(), null);
  assert.equal(attentionStop(), false);
});

test("jsdom cannot answer the geometric half, and says so rather than passing", () => {
  // The check that keeps the rest of this file honest. If jsdom ever did lay out, this fails and the
  // geometric assertions above would be worth writing against the real DOM.
  const row = viewer.window.document.querySelector("#diff2html-container .d2h-file-side-diff tr");
  assert.ok(row, "the fixture has no diff rows at all, so nothing in this file is measuring the viewer");
  assert.equal(row.getBoundingClientRect().height, 0,
    "jsdom laid something out; the coverage numbers in this file could now be checked against real geometry");
});
