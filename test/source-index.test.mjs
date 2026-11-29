import { test, after } from "node:test";
import assert from "node:assert/strict";
import { changeSetIsland, computeChangeSet, enumerateProjectPaths, parseUnifiedDiff } from "../dist/diff.js";
import { makeReviewHtml, cleanupFixtures } from "./helpers/fixture.mjs";

after(cleanupFixtures);

test("computeChangeSet: changed paths + added line numbers, /dev/null excluded", () => {
  const diffFiles = [
    { displayPath: "src/a.ts", hunks: [{ lines: [{ kind: "add", newLine: 3 }, { kind: "del", oldLine: 2 }, { kind: "add", newLine: 4 }] }] },
    { displayPath: "/dev/null", hunks: [] },
    { displayPath: "src/b.ts", hunks: [{ lines: [{ kind: "context", newLine: 1 }] }] },
  ];
  const { changed, changedLinesByPath } = computeChangeSet(diffFiles);
  assert.deepEqual([...changed].sort(), ["src/a.ts", "src/b.ts"], "/dev/null is not a changed path");
  assert.deepEqual(changedLinesByPath.get("src/a.ts"), [3, 4], "only added lines are recorded");
  assert.deepEqual(changedLinesByPath.get("src/b.ts"), [], "a file with no adds records an empty list");
});

test("computeChangeSet: a deletion is anchored to the last new-side line before the gap", () => {
  // Driven through the real parser, because a hand-written line kind is a guess: the fixture above spells a
  // delete "del" and the parser only ever writes "delete", so a literal would have reported no deletions at
  // all and passed. The answers below are read off the diff text, which is the one spelling that cannot rot.
  // The deletion sits deep inside its hunk on purpose. Anchored to the hunk head instead of to the line
  // before the gap, every answer below would still be 1 and 20, and this test would pass while pointing at
  // the wrong line — the first version of it did exactly that.
  const diffText = [
    "diff --git a/src/a.ts b/src/a.ts",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -1,4 +1,4 @@",
    " keep();",
    " second();",
    "+fresh();",
    "-gone();",
    " after();",
    "@@ -20,2 +20,1 @@",
    "-first();",
    " second();",
    "",
  ].join("\n");
  const files = parseUnifiedDiff(diffText);
  assert.equal(files.length, 1, "the fixture is one file");
  assert.deepEqual(files[0].hunks[0].lines.map((l) => l.kind),
    ["context", "context", "add", "delete", "context"],
    "presence first: the parser really does emit an add and a delete here");

  const { changedLinesByPath, deletedLinesByPath } = computeChangeSet(files);
  assert.deepEqual(changedLinesByPath.get("src/a.ts"), [3], "the one added line keeps its new-side number");
  assert.deepEqual(deletedLinesByPath.get("src/a.ts"), [3, 20],
    "the deletion anchors to line 3, the last new-side line before the gap — not to the hunk head at 1 — "
    + "and a hunk that opens with a delete falls back to its own newStart");
});

test("changeSetIsland: the island carries a deletion-only file nothing else can point at", () => {
  const diffText = [
    "diff --git a/src/only-removed.ts b/src/only-removed.ts",
    "--- a/src/only-removed.ts",
    "+++ b/src/only-removed.ts",
    "@@ -4,3 +4,2 @@",
    " above();",
    "-removedBehaviour();",
    " below();",
    "",
  ].join("\n");
  const island = changeSetIsland(parseUnifiedDiff(diffText));
  assert.deepEqual(island.added["src/only-removed.ts"], [],
    "a deletion-only change adds nothing, which is why the added-line reader alone cannot name it");
  assert.deepEqual(island.deleted["src/only-removed.ts"], [4], "the deletion still has a line to land on");
});

test("enumerateProjectPaths: tracked + untracked source candidates, sorted, includes changed paths", async () => {
  const { dir } = await makeReviewHtml([
    { path: "src/keep.ts", before: "const a = 1;\n", after: "const a = 2;\n" },
    { path: "lib/other.ts", before: "const b = 1;\n", after: "const b = 1;\n" },
  ], { lazyLoad: true, app: true });

  const paths = enumerateProjectPaths(dir, new Set(["src/keep.ts"]));
  assert.ok(paths.includes("src/keep.ts"), "the changed file is enumerated");
  assert.ok(paths.includes("lib/other.ts"), "an unchanged source candidate is enumerated too (full-tree index)");
  assert.deepEqual(paths, [...paths].sort((a, b) => a.localeCompare(b)), "output is locale-sorted for stable order");

  assert.ok(enumerateProjectPaths(dir, new Set(["dist/bundle.js"])).includes("dist/bundle.js"),
    "a file you changed is reachable even where the tree would never offer it, which is why changed is added unfiltered");
});
