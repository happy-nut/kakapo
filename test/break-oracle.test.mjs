// The break oracle scores how well a cold reader can say what a change does and what might break
// (docs/review/break-oracle.md). Every number it produces cites a commit and a case, and a citation is the
// thing that rots: a corpus re-derive drops a case, a rebase or a squash takes a commit's sha with it, and a
// stale score then reads as a measurement of a change nobody can look at any more.
//
// So this file does not check the rubric's judgement — no test can. It checks that everything the rubric and
// the numbers point at is still here, and it names what is missing rather than reporting a count.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { noteCeiling } from "../scripts/break-oracle.mjs";
import assert from "node:assert/strict";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));

// A test that reports "nothing it cites is missing" has to be shown failing, and the only way to show that
// is to hand it a citation this repository really does not have. These two point at the shipped files unless
// a control run redirects them, which is what `break-oracle.mjs` prints the command for. Nothing but a
// control run sets them, so the default is always the measured one.
const RUBRIC_PATH = process.env.KAKAPO_BREAK_ORACLE_RUBRIC ?? join(ROOT, "test", "fixtures", "break-oracle.json");
const NUMBERS_PATH = process.env.KAKAPO_BREAK_ORACLE_NUMBERS ?? join(ROOT, "perf", "break-oracle.json");
const RUBRIC = JSON.parse(readFileSync(RUBRIC_PATH, "utf8"));
const CORPUS = read("test/fixtures/seeded-defects.json");

// `git cat-file -e` answers for one object per process, and a case cites two. One batch asks for all of them
// at once: the probe that ran a process per sha took longer than the whole suite it sits in.
function present(shas) {
  const unique = [...new Set(shas)];
  if (!unique.length) return new Set();
  const out = execFileSync("git", ["cat-file", "--batch-check=%(objectname) %(objecttype)"], {
    cwd: ROOT, encoding: "utf8", input: `${unique.join("\n")}\n`,
  });
  const here = new Set();
  for (const line of out.trim().split("\n")) {
    const [name, type] = line.split(" ");
    if (type === "commit") here.add(name);
  }
  return here;
}

// The control. A test that reports "every commit is present" has to be able to say the opposite, and a
// reader of this file should be able to see that it can.
test("the commit check can tell a missing commit from a present one", () => {
  const real = RUBRIC.cases[0].fix;
  const invented = "0".repeat(40);
  const here = present([real, invented]);
  assert.ok(here.has(real), `${real} is cited by the rubric and this repository does not have it`);
  assert.ok(!here.has(invented), "the check reported an all-zero sha as a commit, so an absence it reports means nothing");
});

test("every case the rubric scores is still in the seeded corpus, in the agent band", () => {
  const byId = new Map(CORPUS.cases.map((c) => [c.id, c]));
  const gone = [];
  const moved = [];
  for (const entry of RUBRIC.cases) {
    const seed = byId.get(entry.id);
    if (!seed) { gone.push(entry.id); continue; }
    if (seed.band !== "agent") moved.push(`${entry.id} is now band ${seed.band}`);
    if (seed.intro !== entry.intro) moved.push(`${entry.id} intro ${entry.intro.slice(0, 12)} -> ${seed.intro.slice(0, 12)}`);
    if (seed.fix !== entry.fix) moved.push(`${entry.id} fix ${entry.fix.slice(0, 12)} -> ${seed.fix.slice(0, 12)}`);
  }
  assert.deepEqual(gone, [], "the rubric scores cases the corpus no longer derives; re-score them or drop them from test/fixtures/break-oracle.json");
  assert.deepEqual(moved, [], "a case the rubric scores is no longer the change it was scored against");
});

test("every commit the rubric cites is in this repository", () => {
  const here = present(RUBRIC.cases.flatMap((c) => [c.intro, c.fix]));
  const missing = [];
  for (const entry of RUBRIC.cases) {
    if (!here.has(entry.intro)) missing.push(`${entry.id} intro ${entry.intro}`);
    if (!here.has(entry.fix)) missing.push(`${entry.id} fix ${entry.fix}`);
  }
  assert.deepEqual(missing, [], "a case cites a commit this repository cannot show, so its key cannot be re-read");
});

test("each case's defect is a line of the diff its reader was shown", () => {
  const empty = RUBRIC.cases.filter((c) => !c.needles?.length).map((c) => c.id);
  assert.deepEqual(empty, [], "a case with no defect text cannot be scored on `breaks`: nothing says what the reader was meant to find");
  const unsupported = [];
  for (const entry of RUBRIC.cases) {
    const dir = join(ROOT, "perf", "blind-reads", entry.id, "screen");
    if (!existsSync(dir)) continue;
    const material = execFileSync("cat", execFileSync("ls", [dir], { encoding: "utf8" }).trim().split("\n").map((f) => join(dir, f)), { encoding: "utf8", maxBuffer: 1 << 28 });
    for (const needle of entry.needles) {
      const text = needle.slice(needle.indexOf(": ") + 2);
      if (!material.includes(text)) unsupported.push(`${entry.id}: ${text.slice(0, 60)}`);
    }
  }
  assert.deepEqual(unsupported, [], "the material handed to a reader does not contain the defect it was scored on finding");
});

test("the recorded levels are levels the rubric declares", () => {
  if (!existsSync(NUMBERS_PATH)) return;
  const numbers = JSON.parse(readFileSync(NUMBERS_PATH, "utf8"));
  const allowed = new Map(RUBRIC.axes.map((axis) => [axis.id, new Set(axis.levels.map((l) => l.level))]));
  const bad = [];
  for (const row of numbers.scores) {
    for (const axis of ["does", "breaks"]) {
      if (row[axis] === null || row[axis] === undefined) continue;
      if (!allowed.get(axis).has(row[axis])) bad.push(`${row.scorer} ${row.case}/${row.reader} ${axis}=${row[axis]}`);
    }
  }
  assert.deepEqual(bad, [], "a score is outside the levels docs/review/break-oracle.md declares");
});

test("every case the numbers report is a case the rubric scores, and every commit they cite is here", () => {
  if (!existsSync(NUMBERS_PATH)) return;
  const numbers = JSON.parse(readFileSync(NUMBERS_PATH, "utf8"));
  const scored = new Set(RUBRIC.cases.map((c) => c.id));
  const stray = [...new Set(numbers.scores.map((row) => row.case.replace(/-budget$/, "")))].filter((id) => !scored.has(id));
  assert.deepEqual(stray, [], "perf/break-oracle.json holds a score for a case the rubric does not define");
  const rows = [...numbers.cases, ...(numbers.budget ?? [])];
  const here = present(rows.flatMap((c) => [c.intro, c.fix]));
  const missing = rows.filter((c) => !here.has(c.intro) || !here.has(c.fix)).map((c) => c.id);
  assert.deepEqual(missing, [], "a recorded score cites a commit this repository does not have, so the number cannot be checked against its key");
});

test("the headline number is the mean the rubric defines", () => {
  if (!existsSync(NUMBERS_PATH)) return;
  const numbers = JSON.parse(readFileSync(NUMBERS_PATH, "utf8"));
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const perCase = numbers.cases.map((c) => mean(c.breaks.levels));
  assert.equal(
    Number((mean(perCase) / 3).toFixed(6)),
    Number(numbers.headline.breakScore.toFixed(6)),
    "the recorded Break Score is not the mean of the per-case reader means over three",
  );
  assert.equal(numbers.headline.cases, numbers.cases.length);
  assert.ok(numbers.headline.screenSource, "a Break Score without its screen source is not comparable to another run");
});

// The agent-note fork, and the one thing that makes its number readable. `note-ceiling` asks whether the
// introducing commit's own message — what `review-bench --with-why` puts on the screen — names the code the
// defect is in. A lexical proxy like that is only worth reading if it can fire at all, so the control is
// the fix's own message, which was written about this very defect: that has to fire on strictly more cases
// than the note does, or the detector is blind to how people write messages and 4 of 37 means nothing.
test("the note-ceiling detector fires on the message written about the defect", () => {
  const out = noteCeiling();
  assert.equal(out.cases, 37, "the agent band, the same one every other number here is over");
  assert.ok(out.controlNamesTheDefect > out.noteNamesTheDefect,
    `the fix's own message names the defect in ${out.controlNamesTheDefect} cases and the introducing `
    + `commit's in ${out.noteNamesTheDefect}; a detector that cannot tell those apart is measuring nothing`);
  assert.ok(out.noteNamesTheDefect > 0,
    "and it is not simply silent — some notes do name the code, which is what makes the ceiling a ceiling");

  // The fraction is not the finding; the names are. Two of the hits are `IntelliJ`, a product this
  // repository's messages name constantly, so the count is an upper bound on an upper bound.
  const named = out.rows.filter((row) => row.note.names.length).map((row) => row.id);
  assert.ok(named.length === out.noteNamesTheDefect, "every counted case is one somebody can go and read");
});
