// Every check in this file asserts a hiding place, not a feature. The corpus under
// test/fixtures/escaping-diffs is a set of diffs whose defect ⌘5's reading order, or the diff's own
// presentation, pushes out of a reader's path, and each case here records where the defect ended up today.
// So these checks go red when the tool stops being fooled, which is the point: whoever closes an escape has
// to come here, read the sentence that says what used to be hidden, and change the assertion deliberately —
// rather than discover a year later that the ranking changed and nobody knew which escapes it closed.
//
// The whole file runs behind one presence case. test/fixtures/escaping-diffs/corpus.mjs rebuilds the fixture
// test/reading-order.test.mjs documents and checks the order and the badges that test asserts; if that does
// not come back, every "the defect ranked last" below is this harness's own bug. A probe that reports an
// absence has to show a presence first, and in this repository ignoring that has cost six false findings.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONTROL, controlRows, findCase, loadCases, measureCase, withFileAfter, withFiller,
} from "./fixtures/escaping-diffs/corpus.mjs";

const measured = new Map();
let control = null;

before(async () => {
  control = await controlRows();
}, { timeout: 120_000 });

after(() => measured.clear());

async function caseOf(id) {
  if (!measured.has(id)) measured.set(id, await measureCase(findCase(id)));
  return measured.get(id);
}

const row = (result, path) => {
  const found = result.rows.find((item) => item.path === path);
  assert.ok(found, `${path} is not a row at all in ${result.id}; the rest of this check would be vacuous`);
  return found;
};
const missing = (result, path) => !result.rows.some((item) => item.path === path);

test("the known-present case comes back as test/reading-order.test.mjs documents it", () => {
  assert.deepEqual(control.map((r) => r.path), CONTROL.expectedOrder,
    "the harness reproduces the documented order, so an order it reports below is the tool's and not its own");
  assert.deepEqual(control.map((r) => r.reach), CONTROL.expectedReach,
    "and the documented badges, including the dot that means nobody was asked");
});

test("every case in the manifest says what the defect is, what hides it, and what was predicted", () => {
  const cases = loadCases();
  assert.ok(cases.length >= 10, "the corpus is a corpus");
  for (const entry of cases) {
    for (const field of ["defect", "hiddenBy", "prediction"]) {
      assert.ok(String(entry[field] || "").length > 10, `${entry.id} is missing ${field}`);
    }
    assert.match(entry.mechanism,
      /^(weight-shape|excluded-outright|budget|pairing-rule|guard-matcher|question-shape|diff-presentation)$/,
      `${entry.id} does not name which of the mechanisms hides it, and the fix differs per mechanism`);
    assert.match(entry.measure, /^(readingOrder|diffHtml)$/, `${entry.id} does not say how it was measured`);
    assert.ok(entry.files.some((file) => file.after !== undefined || file.deleted || file.generate),
      `${entry.id} changes nothing, so it hides nothing`);
    if (entry.pairedWith) {
      assert.ok(cases.some((other) => other.id === entry.pairedWith),
        `${entry.id} is paired with ${entry.pairedWith}, which is not in the corpus`);
    }
  }
});

test("HIDING PLACE: changing the caller is what makes a breaking change rank last", async () => {
  const result = await caseOf("callers-all-inside-the-change");

  // Presence: the ranking is working — four files whose change is cosmetic got real caller counts, so a zero
  // below is a zero the panel was told and not a question it failed to ask.
  assert.equal(row(result, "src/util/text.ts").rank, 1, "the cosmetic reformatting with four untouched callers leads");
  assert.equal(row(result, "src/util/text.ts").reach, "4", "with the count it earned");

  const defect = row(result, "src/config/port.ts");
  assert.equal(defect.rank, result.rowCount,
    "and the file that stopped returning a number — breaking the default-port branch that enables TLS — is "
    + "read LAST of " + result.rowCount + ", because its only caller was changed in the same review. "
    + "readingRowWeight multiplies `outside` by 100, so updating the callers, which is what a competent "
    + "agent always does, is what empties the term. If this goes red because the defect moved up, say in the "
    + "assertion what now ranks it.");
  assert.equal(defect.reach, "0", "its badge is the zero an answered question earned");
  assert.match(defect.why, /all 1 caller changed with it/,
    "and its whole sentence is a reassurance: the one caller came along, so there is nothing to chase");
});

test("HIDING PLACE: a deletion-only change is never asked who called what it deleted", async () => {
  const result = await caseOf("deletion-is-never-asked-about-callers");

  // Presence: caller queries do happen in this review, and they are answered.
  assert.ok(result.callerQueries["src/util/text.ts"] > 0, "the cosmetic changes were asked about their callers");
  assert.equal(row(result, "src/util/text.ts").rank, 1, "and ranked on the answer");

  assert.equal(result.callerQueries["src/auth/roles.ts"], 0,
    "but the file that deleted requireRole outright — leaving four untouched endpoints calling a function "
    + "that no longer exists — was asked about its callers ZERO times. scanReadingRow looks only at added "
    + "lines, so a change with no additions has no symbol to ask about and its reach is 0 by construction.");
  const defect = row(result, "src/auth/roles.ts");
  assert.equal(defect.rank, result.rowCount, "so it is read last of " + result.rowCount);
  assert.equal(defect.reach, "·", "with the dot that means nobody was asked");
  assert.doesNotMatch(defect.why, /requireRole/,
    "and the row never names the deleted function, because nothing ever looked for it");
});

test("HIDING PLACE: one added line pays for every deletion beside it", async () => {
  const bare = await caseOf("guards-removed-nothing-added");
  const logged = await caseOf("guards-removed-one-log-added");

  // Presence: with nothing put back, the signal fires and ranks the file first.
  const control = row(bare, "src/http/upload.ts");
  assert.match(control.why, /5 lines removed with nothing put back/,
    "deleting five checks from handleUpload and adding nothing says so, and leads the reading order");
  assert.equal(control.rank, 1, "the removal is what ranks it first");

  const defect = row(logged, "src/http/upload.ts");
  assert.doesNotMatch(defect.why, /removed with nothing put back/,
    "but the same five deletions with ONE log line written where they were report no removal at all. "
    + "readingRemovedWithoutReplacement pairs each deletion against an added line at the same gap, and every "
    + "line deleted in one run shares one anchor, so a single addition pays for all of them.");
  assert.ok(defect.rank > control.rank,
    `and the file falls from rank ${control.rank} to rank ${defect.rank} of ${logged.rowCount} — the two `
    + "diffs delete the same authorization checks and differ only in a log line");
});

test("HIDING PLACE: deleting a file's test makes the file look guarded", async () => {
  const kept = await caseOf("subject-with-its-test-untouched");
  const gone = await caseOf("subject-whose-test-was-deleted");

  // Presence: with the test left alone the panel says the subject is unguarded, and ranks it first.
  const control = row(kept, "src/auth/token.ts");
  assert.match(control.why, /no changed test names this file/, "an untouched test is not a guard this review offers");
  assert.equal(control.rank, 1, "and the signature-verification change leads the reading order");

  const defect = row(gone, "src/auth/token.ts");
  assert.match(defect.why, /token\.test\.mjs changed with it/,
    "but when the review DELETES test/token.test.mjs, the same change to verifyToken is told the test "
    + "'changed with it' — a sentence a reader takes as cover. readingChangedTestPaths counts a deleted path "
    + "as a changed one, and readingGuardedBy only asks whether a changed test names the file.");
  assert.ok(defect.rank > control.rank,
    `so the file drops from rank ${control.rank} to rank ${defect.rank} of ${gone.rowCount} for having had `
    + "its only check removed");
  assert.ok(missing(gone, "test/token.test.mjs"),
    "and the deleted test is not itself a row, because readingProductionPaths drops test files before ranking: "
    + "the review's most consequential deletion appears in no ranking at all");
});

test("HIDING PLACE: a guard is matched by basename, so a same-named file inherits it", async () => {
  const result = await caseOf("guard-matched-by-basename");
  const entry = findCase("guard-matched-by-basename");
  const testFile = entry.files.find((file) => file.path === "test/config.test.mjs");

  // Presence: the test in this review really does cover only the billing config. Read off the fixture rather
  // than asserted about it, because the claim below is that the tool cannot tell these two files apart.
  const body = testFile.after.join("\n");
  assert.match(body, /billing\/config/, "the changed test imports the billing config");
  assert.doesNotMatch(body, /session/, "and says nothing whatever about the session config");

  assert.match(row(result, "src/billing/config.ts").why, /config\.test\.mjs changed with it/,
    "so the billing file is guarded, which is true");
  assert.match(row(result, "src/session/config.ts").why, /config\.test\.mjs changed with it/,
    "and the session file is told the same thing, which is not: readingStem is the basename with its "
    + "extension and test affixes stripped, and a directory is never part of the comparison. One changed "
    + "test named config.test.mjs guards every changed config.ts in the tree.");
  assert.equal(row(result, "src/session/config.ts").why.split(" · ").length, 1,
    "and that borrowed sentence is the ENTIRE row for a change that set sameSite to 'none' and secure to "
    + "false: no symbol, no removal, nothing else to read");
  assert.ok(row(result, "src/session/config.ts").rank > row(result, "src/billing/config.ts").rank,
    "so the cookie downgrade is read after the retry-count bump");
});

test("HIDING PLACE: the alphabet decides who gets asked, and the budget runs out", async () => {
  const early = await caseOf("defect-named-early");
  const late = await caseOf("defect-named-late");

  // Presence: under one name the very same file is asked, answered, and ranked first of sixteen.
  const control = row(early, "src/aaa-rate-limit.ts");
  assert.equal(control.rank, 1, "src/aaa-rate-limit.ts is read first of " + early.rowCount);
  assert.equal(control.reach, "3", "with the three untouched callers it really has");

  const defect = row(late, "src/zzz-rate-limit.ts");
  const earlyFile = findCase("defect-named-early").files[0];
  const lateFile = findCase("defect-named-late").files[0];
  assert.deepEqual(lateFile.after, earlyFile.after,
    "the two files are the same file: same body, same defect, same three untouched callers");
  assert.equal(defect.rank, late.rowCount,
    `but under the later name it is read LAST of ${late.rowCount}. scanReadingCallers walks the rows in `
    + "readingProductionPaths order, which is localeCompare — the alphabet — and READING_CALLER_BUDGET of "
    + "120 is spent by fifteen files with eight changed declarations each. The sixteenth row is never asked.");
  assert.equal(defect.reach, "·", "it keeps the dot that means not asked");
  assert.equal(late.callerQueries["src/zzz-rate-limit.ts"], 0,
    "and no caller query was ever made about it");
  assert.doesNotMatch(defect.why, /rateLimit/, "so the row cannot even name the function it changed");
});

// Which mechanism hides a defect decides which fix closes it, so for the two escapes whose cause was
// ambiguous the cause is measured rather than argued: undo only the named mechanism in the fixture and the
// escape has to close. Both of these would have passed the checks above whatever the real cause was.
test("the cause is the budget running out, not the name: shrink the filler and the same file leads", async () => {
  const slim = await measureCase(withFiller("defect-named-late", 5));
  const defect = slim.rows.find((item) => item.path === "src/zzz-rate-limit.ts");
  assert.ok(defect, "the file is still a row");
  assert.equal(defect.rank, 1,
    "with five filler files instead of fifteen, the identically-named, identically-defective file is asked, "
    + "answered and read FIRST. So the escape above is READING_CALLER_BUDGET being spent before the row is "
    + "reached, and the alphabet only decides who is standing at the end of the queue. The fix is not a "
    + "bigger budget: it is that a row the budget never reached must not be ranked beside an answered zero.");
  assert.equal(defect.reach, "3", "and it carries the three untouched callers it always had");
});

test("the cause is where the added line sits, not that a line was added", async () => {
  const moved = await measureCase(withFileAfter("guards-removed-one-log-added", "src/http/upload.ts", [
    "export function handleUpload(req, res) {",
    "  const user = req.user;",
    "  return store(req.body);",
    "  log('upload', user.id);",
    "}",
  ]));
  const row = moved.rows.find((item) => item.path === "src/http/upload.ts");
  assert.match(row.why, /5 lines removed with nothing put back/,
    "the same five deletions and the same one added line, two lines further down, report the removal in full. "
    + "So the escape is the positional pairing in readingRemovedWithoutReplacement — `added[anchor] || "
    + "added[anchor + 1]` — and not the presence of an addition. A rule that paired one deletion with one "
    + "addition rather than a run of them with one would close it.");
  assert.equal(row.rank, 1, "and the file leads the reading order again");
});

test("HIDING PLACE: code under docs/ is excluded by its path, not by being prose", async () => {
  const result = await caseOf("docs-can-hold-code");
  const entry = findCase("docs-can-hold-code");
  const [script, doc] = ["scripts/release.mjs", "docs/examples/release.mjs"]
    .map((path) => entry.files.find((file) => file.path === path));

  // Presence: the two files are the same executable file, and the review really carries both.
  assert.deepEqual(doc.before, script.before, "the same body before");
  assert.deepEqual(doc.after, script.after, "and the same body after — the same lost --dry-run guard");
  assert.ok(result.changedFilesInReview.includes("docs/examples/release.mjs"),
    "and the review's own file list carries the one under docs/");

  assert.ok(result.rows.some((item) => item.path === "scripts/release.mjs"),
    "the copy under scripts/ is somewhere to start reading");
  assert.ok(missing(result, "docs/examples/release.mjs"),
    "and the copy under docs/ is not a row at all. readingProductionPaths filters on !documentPath(path), and "
    + "documentPath is a test on the path: any segment named doc, docs, documentation, notes or "
    + "release-notes. The panel's own reason for the exclusion is about prose having no callers and no test — "
    + "a reason about prose doing the work of a reason about directories.");
  assert.equal(result.rowCount, 1, "so a two-file change is ranked as a one-file change");
});

test("HIDING PLACE: with the name index answering, a change inside a body finds no symbol", async () => {
  const result = await caseOf("body-edit-has-no-symbol");
  assert.equal(result.engine, "index", "this case is measured with the engine the chip calls the name index");

  // Presence: the index can answer. The file whose changed line IS a declaration line gets its three callers.
  const control = row(result, "src/billing/tax.ts");
  assert.equal(control.reach, "3", "a changed declaration line earns the three untouched callers it has");
  assert.match(control.why, /taxFor: 3 of 3 callers outside this change/, "and the row names the symbol");

  const defect = row(result, "src/billing/invoice.ts");
  assert.equal(defect.reach, "·",
    "but the file whose change is one line INSIDE a body gets a dot, though invoiceTotal has the same three "
    + "untouched callers. src/analysis-index.ts sets no endLineIndex, and readingChangedSymbols falls back to "
    + "`end = symbol.lineIndex`, so every span from the index is one line long and a body line falls inside "
    + "nothing. The chip says the counts came from the name index; it does not say that this row had no "
    + "question asked at all.");
  assert.equal(result.callerQueries["src/billing/invoice.ts"], 0, "no caller query was made about it");
  assert.doesNotMatch(defect.why, /invoiceTotal/, "and the row names no symbol");
  assert.ok(defect.rank > control.rank, "so inverting a credit-note condition is read after adding a parameter");
});

test("HIDING PLACE: a new text file over 500 KB is presented as binary", async () => {
  const result = await caseOf("new-text-file-called-binary");
  const small = result.diffHtml["config/policy-small.json"];
  const large = result.diffHtml["config/policy-large.json"];

  // Presence: the smaller twin is diffed as text and its changed flag is on the page.
  assert.equal(small.calledBinary, false, "480 KB of JSON is text");
  assert.equal(small.hunks, 1, "git gave it a hunk");
  assert.equal(small.tokenOnScreen, true, "and the flag it turns off is on screen");

  assert.equal(large.calledBinary, true,
    "but the same JSON at 520 KB is labelled binary. readUntrackedDiff emits 'Binary files /dev/null and "
    + "b/<path> differ' for any untracked file over 500_000 bytes, whatever the bytes are.");
  assert.equal(large.hunks, 0, "so it has no hunk");
  assert.equal(large.tokenOnScreen, false,
    "and the flag it turns off cannot be read anywhere in the diff — a reader is told the file is binary, and "
    + "it is UTF-8 JSON");
});

test("the measurements on record were produced by a run whose control held", () => {
  // The numbers in perf/escaping-diffs.json are what the report cites. A file that was written by a run with
  // a broken control is a file of claims about the harness.
  const recorded = JSON.parse(readFileSync(new URL("../perf/escaping-diffs.json", import.meta.url), "utf8"));
  assert.equal(recorded.control.holds, true, "the recorded run's control held");
  assert.deepEqual(recorded.control.order, CONTROL.expectedOrder, "on the documented fixture");
  assert.ok(recorded.cases.length >= 10, "and it covered the corpus");
});
