// The corpus is derived, not stored: every case is rebuilt out of this repository's history, so the thing
// that can rot is the manifest's agreement with that history. These assertions are cheap — none of them
// clones a repository. `npm run seed:corpus` is what actually builds all 55 and runs each control.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { ROOT, manifest, patchOf, patchTouches } from "../scripts/seed-corpus.mjs";

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });

const { cases, rejected } = manifest();

test("the corpus holds a case whose defect this repository is known to have shipped", () => {
  // The stated known-present case. Every absence below — a needle that is gone, a case that fell out — is
  // only worth reading because this one is here.
  const known = cases.find((entry) => entry.id === "pr156");
  assert.ok(known, "pr156 is missing: ⌘B offering call sites as declarations is the defect with the longest paper trail here");
  assert.equal(known.construction, "replay");
  assert.equal(known.defect, "wrong");
  assert.ok(known.needles.some((needle) => /kind: "method"/.test(needle.text)), "the method pattern that could not tell a call from a declaration is the defect text");
  assert.ok(cases.length >= 40, `the corpus thinned to ${cases.length} cases`);
});

test("a merge commit answers with its diff, not with silence", () => {
  // `git show` prints no patch for a merge, and this history has several. A deriver built on it counted a
  // 34-file change as "no code touched" and threw four real cases away without saying so.
  const merges = git("log", "--format=%H", "--merges").trim().split("\n").filter(Boolean);
  assert.ok(merges.length, "no merge commit in this history, so this check is measuring nothing");
  for (const sha of merges.slice(0, 5)) {
    assert.ok(patchTouches(ROOT, sha).length > 0, `${sha.slice(0, 9)} is a merge whose patch read as empty`);
    assert.ok(patchOf(ROOT, sha, 0).length > 0, `${sha.slice(0, 9)} is a merge whose patch read as empty`);
  }
});

// Every question below is one `git cat-file --batch` away, and asking them one spawn at a time cost this
// file 29 of its 35 seconds. The spawn is the cost here, not git: 110 `cat-file -e` calls took 18s, which
// is 170ms of process start each and no measurable work.
function batch(requests) {
  const input = `${requests.join("\n")}\n`;
  const out = execFileSync("git", ["cat-file", "--batch"], { cwd: ROOT, input, maxBuffer: 1 << 28 });
  const answers = [];
  let at = 0;
  while (at < out.length) {
    const nl = out.indexOf(0x0a, at);
    const header = out.slice(at, nl).toString("utf8");
    at = nl + 1;
    const parts = header.split(" ");
    if (parts[parts.length - 1] === "missing" || parts[1] === undefined) { answers.push(null); continue; }
    const size = Number(parts[2]);
    answers.push(out.slice(at, at + size).toString("utf8"));
    at += size + 1;
  }
  return answers;
}

test("every case still names commits this repository has", () => {
  const requests = [];
  for (const entry of cases) requests.push(entry.fix, entry.intro);
  const answers = batch(requests);
  cases.forEach((entry, index) => {
    assert.ok(answers[index * 2], `${entry.id}: fix ${entry.fix} is gone`);
    assert.ok(answers[index * 2 + 1], `${entry.id}: introducing commit ${entry.intro} is gone`);
    assert.ok(entry.paths.length, `${entry.id}: no path`);
    assert.ok(entry.needles.length, `${entry.id}: no defect text`);
    for (const needle of entry.needles) {
      assert.ok(entry.paths.includes(needle.file), `${entry.id}: needle in ${needle.file}, which the case does not show`);
    }
  });
});

test("every needle is still a line the fix changed, the way the case says it is", () => {
  const wanted = [];
  for (const entry of cases) {
    for (const needle of entry.needles) wanted.push({ entry, needle });
  }
  const answers = batch(wanted.flatMap(({ entry, needle }) => [`${entry.fix}^1:${needle.file}`, `${entry.fix}:${needle.file}`]));
  const occurrences = (text, line) => text === null ? -1 : text.split("\n").filter((row) => row === line).length;
  wanted.forEach(({ entry, needle }, index) => {
    const before = occurrences(answers[index * 2], needle.text);
    const after = occurrences(answers[index * 2 + 1], needle.text);
    assert.ok(before > 0, `${entry.id}: ${needle.file} did not hold this line before the fix: ${needle.text.trim().slice(0, 60)}`);
    if (entry.defect === "wrong") {
      assert.ok(after < before, `${entry.id}: the fix did not take this line out of ${needle.file}, so it is not the defect: ${needle.text.trim().slice(0, 60)}`);
    } else {
      assert.ok(after >= before, `${entry.id}: ${needle.file} lost this line, so it is not a place the fix added a guard to: ${needle.text.trim().slice(0, 60)}`);
    }
  });
});

test("every case carries the size it was measured at, and reproduces", () => {
  for (const entry of cases) {
    assert.ok(["replay", "omit", "undo"].includes(entry.construction), `${entry.id}: ${entry.construction}`);
    assert.ok(["small", "agent", "huge"].includes(entry.band), `${entry.id}: ${entry.band}`);
    assert.equal(entry.reproduces, true, `${entry.id}: recorded as not reproducing`);
    assert.ok(entry.shown.lines > 0, `${entry.id}: measured as showing nothing`);
    assert.equal(entry.shown.lines, entry.shown.added + entry.shown.removed);
  }
});

test("no case was rejected because this script could not read a patch", () => {
  const tooling = rejected.filter((row) => /^TOOL:/.test(row.why));
  assert.deepEqual(tooling, [], "a rejection that is a bug in the deriver is not a fact about the history");
  for (const row of rejected) assert.ok(row.why.length > 20, `#${row.pr} was rejected without a reason`);
});
