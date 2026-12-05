import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseUnifiedDiff } from "../dist/diff.js";
import {
  REGION_DETECTORS,
  classifyFile,
  costToNeedles,
  detectInteriorHunks,
  detectValueFlips,
  leadingRegion,
  locateNeedles,
  policies,
  protocol,
  scoreCase,
} from "../scripts/reading-protocol.mjs";

// The protocol is a file somebody reads and a set of detectors a run executes. Nothing makes them the same
// thing, so this is what makes them the same thing: the ids, their order, and the fact that each one fires
// on a case where the answer is already known and declines on one where it is not.

test("every region the protocol declares is a region the code detects, in the same order", () => {
  const declared = protocol().regions;
  assert.deepEqual(
    declared.map((region) => region.id),
    REGION_DETECTORS.map(([id]) => id),
    "test/fixtures/reading-protocol.json and REGION_DETECTORS in scripts/reading-protocol.mjs name "
    + "different regions, or name them in a different order — the order is the search pattern, so a "
    + "disagreement about it is a disagreement about what gets read first",
  );
  assert.deepEqual(
    declared.map((region) => region.order),
    declared.map((_region, index) => index + 1),
    "the `order` field in the protocol file is not 1..n in the order the regions are listed",
  );
  for (const region of declared) {
    assert.ok(region.what && region.detect && region.reader && region.control?.present && region.control?.absent,
      `region ${region.id} is missing what / detect / reader / control`);
  }
});

// The prose has a copy of the region list in it, as a table a human reads. Two copies of an ordered list is
// the shape this repository has been bitten by before, so the copy is checked rather than trusted.
test("the document's region table is the protocol's regions, in the protocol's order", () => {
  const doc = readFileSync(new URL("../docs/review/reading-protocol.md", import.meta.url), "utf8");
  const table = doc.split("\n")
    .map((line) => /^\|\s*(\d+)\s*\|\s*`([a-z-]+)`\s*\|/.exec(line))
    .filter(Boolean)
    .map((match) => ({ order: Number(match[1]), id: match[2] }));
  assert.ok(table.length, "docs/review/reading-protocol.md has no region table any more");
  assert.deepEqual(table, protocol().regions.map((region) => ({ order: region.order, id: region.id })),
    "the region table in docs/review/reading-protocol.md and test/fixtures/reading-protocol.json "
    + "disagree about which regions there are or what order they are visited in");
});

const diffOf = (path, hunks) => parseUnifiedDiff(
  [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, ...hunks].join("\n"),
)[0];

test("a value flip is a line whose literal changed and nothing else, and a rewritten line is not one", () => {
  const flipped = diffOf("src/pins.ts", [
    "@@ -3,3 +3,3 @@",
    " const other = 1;",
    '-  kotlin: "271.1980.0",',
    '+  kotlin: "271.2085.0",',
    " const tail = 2;",
  ]);
  assert.equal(detectValueFlips(flipped), 1, "a version pin moving is the shape this region exists for");

  const rewritten = diffOf("src/pins.ts", [
    "@@ -3,3 +3,3 @@",
    " const other = 1;",
    '-  kotlin: "271.1980.0",',
    '+  kotlinServer: "271.1980.0",',
    " const tail = 2;",
  ]);
  assert.equal(detectValueFlips(rewritten), 0,
    "a line whose identifier changed is not a value flip — without this the detector fires on every edit");

  const untouchedLiteral = diffOf("src/pins.ts", [
    "@@ -3,3 +3,3 @@",
    " const other = 1;",
    "-  return a + b;",
    "+  return a - b;",
    " const tail = 2;",
  ]);
  assert.equal(detectValueFlips(untouchedLiteral), 0, "a line with no literal in it cannot be a value flip");
});

test("an interior hunk is one git names an enclosing declaration for and that does not change it", () => {
  const inside = diffOf("src/a.ts", [
    "@@ -10,3 +10,3 @@ export function readProjectLayout(root: string) {",
    "   const seen = 1;",
    "-  return seen;",
    "+  return seen + 1;",
  ]);
  assert.equal(detectInteriorHunks(inside), 1,
    "the hunk header names the function and the body is what moved: the contract is off-screen above it");

  const atTheHead = diffOf("src/a.ts", [
    "@@ -10,3 +10,3 @@ export function readProjectLayout(root: string) {",
    "   const seen = 1;",
    "-export function readProjectLayout(root: string) {",
    "+export function readProjectLayout(root: string, deep: boolean) {",
  ]);
  assert.equal(detectInteriorHunks(atTheHead), 0,
    "a hunk that changes the declaration line itself shows its own head, so it is not interior");

  const noContext = diffOf("src/a.ts", ["@@ -1,2 +1,2 @@", "-const a = 1;", "+const a = 2;"]);
  assert.equal(detectInteriorHunks(noContext), 0, "no funcname on the header, no claim");
});

const facts = (over = {}) => ({
  path: "src/a.ts", status: "modified", shown: 10, largestHunk: 10, hunks: 1,
  valueFlips: 0, interiorHunks: 0, outside: 0, callers: 0, answered: true,
  guard: "", removed: 0, scope: "production", prose: false, ...over,
});

test("each region fires on the case the protocol says it fires on, and on no other", () => {
  const fires = {
    "escaping-declaration": facts({ outside: 3 }),
    "removal-without-replacement": facts({ removed: 2 }),
    "changed-default": facts({ valueFlips: 1 }),
    "interior-hunk": facts({ interiorHunks: 1 }),
    "new-file": facts({ status: "added" }),
    "renamed-file": facts({ status: "renamed" }),
    "changed-test": facts({ path: "test/a.test.mjs", scope: "test" }),
    "changed-prose": facts({ path: "README.md", prose: true }),
    "unclassified": facts(),
  };
  for (const [id, detect] of REGION_DETECTORS) {
    if (id === "unclassified") continue;
    assert.ok(detect(fires[id]), `${id} did not fire on its own positive control`);
    assert.ok(!detect(facts()), `${id} fires on a file that has none of it — the absence it reports is worthless`);
  }
  assert.deepEqual(classifyFile(facts()), ["unclassified"],
    "a file no region claims has to land somewhere, or the terminator cannot say the read is finished");
  assert.deepEqual(classifyFile(facts({ outside: 1, removed: 1 })),
    ["escaping-declaration", "removal-without-replacement"],
    "a file can be in more than one region; the order is the protocol's");
  assert.equal(leadingRegion(facts({ interiorHunks: 1, outside: 2 })), "escaping-declaration",
    "a file is placed by the lowest-numbered region it belongs to");
});

test("a needle is located by the shown lines above it, counting its own file only", () => {
  const files = parseUnifiedDiff([
    "diff --git a/src/first.ts b/src/first.ts",
    "--- a/src/first.ts",
    "+++ b/src/first.ts",
    "@@ -1,2 +1,3 @@",
    " const head = 0;",
    "+const added = 1;",
    "+const target = 2;",
    "diff --git a/src/second.ts b/src/second.ts",
    "--- a/src/second.ts",
    "+++ b/src/second.ts",
    "@@ -1,1 +1,2 @@",
    " const head = 0;",
    "+const elsewhere = 3;",
  ].join("\n"));
  const located = locateNeedles(files, [
    { file: "src/first.ts", text: "const target = 2;" },
    { file: "src/second.ts", text: "const elsewhere = 3;" },
    { file: "src/first.ts", text: "nothing in this diff says this" },
  ]);
  assert.deepEqual(located.map((needle) => [needle.path, needle.offset]), [
    ["src/first.ts", 2],
    ["src/second.ts", 1],
    ["", Infinity],
  ], "offsets are per file, and a needle the diff does not hold is not quietly given one");
});

// The scorer's own controls. A policy that reads the needle's file first must never miss; one that reads it
// last must miss as soon as the budget is smaller than everything before it. If those two ever agree, the
// number the table prints is not measuring an order at all.
const twoFileCase = {
  id: "synthetic",
  band: "agent",
  files: [
    { path: "src/big.ts", status: "modified", shown: 300, largestHunk: 300, hunks: 1, valueFlips: 0, interiorHunks: 0, outside: 9, callers: 9, answered: true, guard: "", removed: 0, scope: "production", prose: false },
    { path: "src/small.ts", status: "modified", shown: 20, largestHunk: 20, hunks: 1, valueFlips: 0, interiorHunks: 0, outside: 0, callers: 0, answered: true, guard: "", removed: 0, scope: "production", prose: false },
  ],
  needles: [{ path: "src/small.ts", offset: 5, text: "x" }],
  reading: {
    lsp: {
      order: ["src/big.ts", "src/small.ts"],
      rows: [{ path: "src/big.ts", weight: 910 }, { path: "src/small.ts", weight: 10 }],
    },
    index: {
      order: ["src/big.ts", "src/small.ts"],
      rows: [{ path: "src/big.ts", weight: 910 }, { path: "src/small.ts", weight: 10 }],
    },
  },
};

test("the scorer can see both a hit and a miss, at a budget that separates them", () => {
  const scored = scoreCase(twoFileCase, 100);
  assert.equal(scored["floor (needle file first)"].firstCost, 5, "the needle's own offset and nothing else");
  assert.equal(scored["floor (needle file first)"].hit, true);
  assert.equal(scored["ceiling (needle file last)"].firstCost, 305, "300 lines of the other file, then the needle");
  assert.equal(scored["ceiling (needle file last)"].hit, false);
  assert.equal(scored["kakapo5 (lsp)"].firstCost, 305,
    "⌘5 puts the file with nine escaping callers first, which costs 300 lines before the needle");
  assert.equal(scoreCase(twoFileCase, 400)["ceiling (needle file last)"].hit, true,
    "and a budget past 305 turns that same miss into a hit — the budget is the operating point, not a verdict");
});

test("a file a policy never lists costs nothing and is never reached", () => {
  const dropped = {
    ...twoFileCase,
    reading: { lsp: { order: ["src/big.ts"], rows: [{ path: "src/big.ts", weight: 910 }] }, index: { order: ["src/big.ts"], rows: [{ path: "src/big.ts", weight: 910 }] } },
  };
  assert.deepEqual(costToNeedles(policies(dropped)["kakapo5 (lsp)"], dropped), [Infinity],
    "the needle is in the file the panel refused to show, so no budget reaches it");
  assert.equal(scoreCase(dropped, 100_000)["kakapo5 (lsp)"].hit, false,
    "and no budget ever will — this is the one miss a bigger budget cannot fix");
});

// Two corpora, two numbers files, and one of them is the narrowed condition. The report folds the real
// window's ⌘5 rows in over the offline ranking, and which run's rows those are has to follow the numbers
// file rather than a flag somebody remembers to pass. It did not, once: `report --wide true` read
// `perf/reading-order-<case>.json` — the narrow window's rows — for every wide case, which scored ⌘5 on
// something close to the narrowing itself while every competing policy walked the whole commit. The tell
// was an identity no real measurement produces: ⌘5 came out at 41%, 15/37, median 64 in both tables, on
// corpora with 25 and 36 multi-file cases.
test("each numbers file declares which corpus it is, so the app's rows can be found", () => {
  const narrow = JSON.parse(readFileSync(new URL("../perf/reading-protocol.json", import.meta.url), "utf8"));
  const wide = JSON.parse(readFileSync(new URL("../perf/reading-protocol-wide.json", import.meta.url), "utf8"));
  assert.equal(narrow.wide, false, "perf/reading-protocol.json is the narrowed corpus and says so");
  assert.equal(wide.wide, true, "perf/reading-protocol-wide.json is the whole-commit corpus and says so");

  // The presence before the absence: the two runs really do show different changes, so a report that read
  // the wrong one would be reading a different set of files and not a rounding difference.
  const byId = new Map(narrow.cases.map((kase) => [kase.id, kase]));
  const wider = wide.cases.filter((kase) => (byId.get(kase.id)?.files.length ?? 0) < kase.files.length);
  assert.ok(wider.length > 20,
    `the wide build shows more files than the narrow one in ${wider.length} of ${wide.cases.length} cases`);
});
