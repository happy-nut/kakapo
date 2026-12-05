import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

// What this file is about: `process.exit()` does not flush, and node's stdout is only synchronous when it
// is a terminal or a file. Through a pipe — a shell capture, a CI log, an agent's tool call — the queued
// tail is dropped, so a script that prints its answer last and then exits prints nothing readable to
// anything that is not a human watching. `scripts/lib/exit.mjs` is the one way out of a script.

// A payload far past a pipe's buffer (64 KiB on macOS, 64 KiB on Linux) so the bare exit cannot accidentally
// fit. The last line is what a reader of a report actually wants, so that is what is asserted.
const LINE = `${"x".repeat(78)}\n`;
const LINES = 8_000;
const TAIL = "THE LAST LINE, WHICH IS THE TABLE\n";

function fixture(dir, how) {
  const file = join(dir, `exit-${how}.mjs`);
  const ending = how === "drained"
    ? `import { exitAfterFlush } from ${JSON.stringify(join(root, "scripts", "lib", "exit.mjs"))};\nawait exitAfterFlush(0);\n`
    : "process.exit(0);\n";
  writeFileSync(file, `for (let at = 0; at < ${LINES}; at += 1) process.stdout.write(${JSON.stringify(LINE)});\n`
    + `process.stdout.write(${JSON.stringify(TAIL)});\n${ending}`);
  return file;
}

function throughAPipe(file) {
  const ran = spawnSync(process.execPath, [file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { status: ran.status, out: ran.stdout ?? "" };
}

test("a drained exit keeps the end of a report a bare exit loses", () => {
  const dir = mkdtempSync(join(tmpdir(), "kakapo-exit-test-"));
  try {
    const whole = LINE.length * LINES + TAIL.length;

    const drained = throughAPipe(fixture(dir, "drained"));
    assert.equal(drained.status, 0, "the helper still exits 0");
    assert.equal(drained.out.length, whole, `the drained run wrote all ${whole} bytes`);
    assert.ok(drained.out.endsWith(TAIL), "and the last line is the one the script meant to end with");

    // The negative control, and it is the reason this test is worth having: the same payload, the same
    // pipe, one line different. If this ever stops truncating, the assertion above has stopped measuring
    // anything and this file should be deleted rather than trusted.
    const bare = throughAPipe(fixture(dir, "bare"));
    assert.equal(bare.status, 0, "the bare run exits 0 too, which is how it hides");
    assert.ok(bare.out.length < whole, `a bare process.exit truncated ${whole} bytes to ${bare.out.length}`);
    assert.ok(!bare.out.endsWith(TAIL), "and lost the line the script was written to print");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Every `process.exit` under `scripts/` is either routed through the helper or named here with the reason it
// does not need to be. A row is a promise that what the script writes before that exit is short enough and
// urgent enough that a drain is the wrong trade; a script that prints a report does not get a row, it gets
// the helper. A new bare exit fails this by name and the author picks one of the two.
// A mention is not a call. Every file here explains in a comment why it exits the way it does, which means
// the word `process.exit` appears in prose beside every real one — counting raw text made the helper itself
// read as two exits. Comments are cut first; a `//` after a colon is left alone so a URL in a string stays
// whole, and a miscount fails loudly as a count mismatch rather than quietly as a pass.
function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const EXEMPT = new Map([
  ["scripts/lib/exit.mjs", { exits: 1, why: "this is the drain" }],
  ["scripts/lib/scratch-dir.mjs", { exits: 3, why: "a signal handler and two crash handlers: the scratch tree has to go before the process does, and the exit code is the whole message" }],
  ["scripts/gpu-probe.mjs", { exits: 3, why: "fail() and the usage line are one line each, and both are called from synchronous probe code that cannot await" }],
  ["scripts/gradle-with-bundled-jdk.mjs", { exits: 2, why: "a wrapper: it forwards Gradle's own status, and Gradle wrote to the inherited stdio itself" }],
  ["scripts/idea-review.mjs", { exits: 2, why: "same wrapper shape — Gradle owns the output and this forwards its status" }],
  ["scripts/stack-trace-oracle.mjs", { exits: 1, why: "fail() is one line on stderr from synchronous extraction code" }],
  ["scripts/stack-trace-samples.mjs", { exits: 1, why: "one line on stderr when no runtime produced a trace" }],
  ["scripts/escape-corpus.mjs", { exits: 2, why: "a refusal and a usage line, one line each" }],
  ["scripts/index-bench.mjs", { exits: 1, why: "the claims it failed are already on stderr line by line; the exit only carries the code" }],
]);

test("every process.exit under scripts/ drains first or is named here", () => {
  const files = execFileSync("git", ["ls-files", "scripts"], { cwd: root, encoding: "utf8" })
    .split("\n").filter((file) => file.endsWith(".mjs"));
  // The presence before the absence: the helper exists, is found by this listing, and does hold an exit.
  assert.ok(files.includes("scripts/lib/exit.mjs"), "the listing reaches the helper");

  const unexplained = [];
  for (const file of files) {
    const exits = (code(readFileSync(join(root, file), "utf8")).match(/process\.exit\(/g) ?? []).length;
    if (!exits) continue;
    const row = EXEMPT.get(file);
    if (!row) { unexplained.push(`${file}: ${exits} bare process.exit — call exitAfterFlush, or add a row saying why not`); continue; }
    if (row.exits !== exits) unexplained.push(`${file}: ${exits} process.exit, the table says ${row.exits} (${row.why})`);
  }
  assert.deepEqual(unexplained, []);
});
