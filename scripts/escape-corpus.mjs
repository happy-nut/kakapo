#!/usr/bin/env node
// The escape corpus: diffs whose defect kakapo's own presentation pushes out of a reader's path.
//
//   node scripts/escape-corpus.mjs list                 what is in the corpus and what each case claims
//   node scripts/escape-corpus.mjs build <id> [dir]     materialise one case's repository, print the path
//   node scripts/escape-corpus.mjs measure [id...]      measure every claim, rewrite perf/escaping-diffs.json
//
// `measure` drives the viewer in jsdom rather than the app, because the orchestrating session owns the one
// debugger port and the one single-instance lock. It opens Cmd+5 against the same repository `build` hands
// over, so a rank measured here is a rank a reader sees there — but a fold, a paint, and anything that needs
// layout are predictions for the app to settle, and are marked so in the manifest.
//
// Before any case is measured, the control below is: it rebuilds the fixture test/reading-order.test.mjs
// documents and checks the order and the sentences that test asserts. A probe that reports an absence has to
// show a presence first, and every number this script prints about a defect going missing is only worth the
// control that came before it.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONTROL, controlRows, findCase, loadCases, loadManifest, materialize, materializeTemp, measureCase,
  withFileAfter, withFiller,
} from "../test/fixtures/escaping-diffs/corpus.mjs";

// Undo the named mechanism in the fixture and the escape has to close, or the mechanism was misnamed and the
// fix would go to the wrong place. These are the two whose cause was ambiguous from the ranking alone.
const NEGATIVE_CONTROLS = [
  {
    of: "defect-named-late", path: "src/zzz-rate-limit.ts", undoes: "the caller budget running out",
    expect: "rank 1, badge 3", entry: () => withFiller("defect-named-late", 5),
  },
  {
    of: "guards-removed-one-log-added", path: "src/http/upload.ts", undoes: "the added line sitting at the gap",
    expect: "rank 1, the removal reported in full",
    entry: () => withFileAfter("guards-removed-one-log-added", "src/http/upload.ts", [
      "export function handleUpload(req, res) {", "  const user = req.user;",
      "  return store(req.body);", "  log('upload', user.id);", "}",
    ]),
  },
];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Only when this file is what node was asked to run. test/escaping-diffs.test.mjs imports the same
// measuring functions, and a CLI that read the test runner's argv would exit the suite before it started.
const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
const [command, ...rest] = invokedDirectly ? process.argv.slice(2) : ["noop"];
if (command === "noop") {
  // imported, not run
} else if (command === "list" || !command) {
  const manifest = loadManifest();
  console.log(manifest.what + "\n");
  for (const entry of loadCases()) {
    console.log(`${entry.id}  [${entry.mechanism}]${entry.pairedWith ? `  paired with ${entry.pairedWith}` : ""}`);
    console.log(`  defect:     ${entry.defect}`);
    console.log(`  hidden by:  ${entry.hiddenBy}`);
    console.log(`  prediction: ${entry.prediction}`);
    console.log(`  files:      ${entry.files.length}\n`);
  }
} else if (command === "build") {
  const entry = findCase(rest[0]);
  const dir = rest[1] ? resolve(rest[1]) : materializeTemp(entry);
  if (rest[1]) materialize(entry, dir);
  console.log(dir);
  console.log(`\n  ${entry.defect}\n`);
  console.log(`  hidden by: ${entry.hiddenBy}`);
  console.log(`  predicted: ${entry.prediction}\n`);
  console.log(`  cd ${dir} && kakapo`);
} else if (command === "measure") {
  const control = await controlRows();
  const order = control.map((row) => row.path);
  const reach = control.map((row) => row.reach);
  const controlHolds = String(order) === String(CONTROL.expectedOrder) && String(reach) === String(CONTROL.expectedReach);
  console.log(`control: ${controlHolds ? "holds" : "FAILED"} — ${order.join(", ")} / badges ${reach.join(", ")}`);
  if (!controlHolds) {
    console.error("the known-present case did not come back as test/reading-order.test.mjs documents it; "
      + "nothing measured after this would be about the tool");
    process.exit(2);
  }
  const wanted = rest.length ? rest.map(findCase) : loadCases();
  const results = [];
  for (const entry of wanted) {
    const measured = await measureCase(entry);
    results.push(measured);
    console.log(`\n${entry.id}  [${entry.mechanism}]`);
    if (measured.diffHtml) {
      for (const [path, value] of Object.entries(measured.diffHtml)) {
        console.log(`  ${path}  ${value.bytes} bytes  status=${value.status} hunks=${value.hunks} calledBinary=${value.calledBinary} tokenOnScreen=${value.tokenOnScreen}`);
      }
      continue;
    }
    for (const row of measured.rows) {
      console.log(`  ${String(row.rank).padStart(2)}/${measured.rowCount}  ${row.reach.padStart(2)}  ${row.path}`);
      console.log(`         ${row.why}`);
    }
    for (const [path, n] of Object.entries(measured.callerQueries)) {
      if (n === 0) console.log(`  caller queries about ${path}: 0`);
    }
  }
  const negatives = [];
  if (!rest.length) {
    for (const control of NEGATIVE_CONTROLS) {
      const measured = await measureCase(control.entry());
      const row = measured.rows.find((item) => item.path === control.path);
      negatives.push({
        of: control.of, path: control.path, undoes: control.undoes, expected: control.expect,
        rank: row?.rank ?? null, rowCount: measured.rowCount,
        reach: row?.reach ?? null, why: row?.why ?? null,
      });
      console.log(`\nnegative control for ${control.of} (undoes ${control.undoes})`);
      console.log(`  ${control.path} -> rank ${row?.rank}/${measured.rowCount} badge ${row?.reach}`);
      console.log(`     ${row?.why}`);
    }
  }
  const out = join(ROOT, "perf", "escaping-diffs.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({
    measuredAt: new Date().toISOString(),
    how: "test/fixtures/escaping-diffs/corpus.mjs materialises each case's repository, dist/build.js builds the "
      + "review, and the viewer is driven in jsdom to open Cmd+5. Symbols come from dist/analysis-index.js and "
      + "a caller is a call site the repository's own masker left in code.",
    control: { order, reach, holds: controlHolds },
    negativeControls: negatives,
    cases: results.map(({ dir, ...rest }) => rest),
  }, null, 2) + "\n");
  console.log(`\nwrote ${out}`);
} else {
  console.error(`unknown command ${command}; try list, build <id>, or measure`);
  process.exit(1);
}
