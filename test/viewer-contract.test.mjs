import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REVIEW_ISLAND } from "../dist/viewer-contract.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const VIEWER_DIR = join(HERE, "..", "src", "viewer");
const viewerSource = readdirSync(VIEWER_DIR)
  .filter((f) => f.endsWith(".js"))
  .map((f) => readFileSync(join(VIEWER_DIR, f), "utf8"))
  .join("\n");

// Every value in the contract, not a list of them: the hand-written list had already fallen behind by two
// islands (project-layout-data, change-set-data), and a gate that has to be remembered is not a gate.
test("every review island id the viewer reads matches the typed contract", () => {
  const ids = Object.values(REVIEW_ISLAND);
  assert.ok(ids.length >= 7, `the contract declares ${ids.length} islands — this gate covers all of them`);
  for (const id of ids) {
    assert.ok(
      viewerSource.includes(`getElementById('${id}')`) || viewerSource.includes(`getElementById("${id}")`),
      `viewer never reads island id "${id}" — producer/consumer drift`,
    );
  }
});
