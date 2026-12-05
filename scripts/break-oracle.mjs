// The oracle for "can a reader who has never seen this change say what it does and what might break".
//
// The rubric is docs/review/break-oracle.md and test/fixtures/break-oracle.json; the material and the
// answers live under perf/blind-reads/; the numbers land in perf/break-oracle.json.
//
//   node scripts/break-oracle.mjs material [<case>...]     build each case's blind-reader material
//   node scripts/break-oracle.mjs key <case>               print the scoring key (never given to a reader)
//   node scripts/break-oracle.mjs leak <case> <answer>     identifiers a blind reader could not have seen
//   node scripts/break-oracle.mjs leak --control <case>    the same detector fed the fix itself; must fire
//   node scripts/break-oracle.mjs contamination            every intro commit against the model cutoff
//   node scripts/break-oracle.mjs table                    perf/blind-reads/scores.json -> perf/break-oracle.json
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, manifest } from "./seed-corpus.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const RUBRIC = join(ROOT, "test", "fixtures", "break-oracle.json");
const READS = join(ROOT, "perf", "blind-reads");
const NUMBERS = join(ROOT, "perf", "break-oracle.json");

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
const rubric = () => JSON.parse(readFileSync(RUBRIC, "utf8"));
const caseOf = (id) => {
  const entry = rubric().cases.find((c) => c.id === id);
  if (!entry) throw new Error(`no case ${id} in ${RUBRIC}`);
  return entry;
};

// A fold is what the window does with a long run of unchanged lines, and leaving them in would make a
// 700-line file unreadable in a way the screen never is. Six lines of each side of a change stay.
const KEEP = 6;
const FOLD_OVER = 20;

// One changed file as the window shows it: the whole file, every line numbered, changed lines marked,
// long unchanged runs folded. `-` rows are the base revision's text, which the inline diff keeps in place.
function fileView(dir, path, untracked) {
  const rows = [];
  if (untracked) {
    const text = readFileSync(join(dir, path), "utf8").split("\n");
    if (text[text.length - 1] === "") text.pop();
    text.forEach((line, i) => rows.push({ mark: "+", n: i + 1, text: line }));
    return rows;
  }
  const patch = git(dir, "diff", "--unified=100000", "HEAD", "--", path);
  let n = 0;
  let started = false;
  for (const line of patch.split("\n")) {
    if (/^@@ -\d+(?:,\d+)? \+(\d+)/.test(line)) { n = Number(/^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line)[1]) - 1; started = true; continue; }
    if (!started) continue;
    if (line.startsWith("+")) { n += 1; rows.push({ mark: "+", n, text: line.slice(1) }); continue; }
    if (line.startsWith("-")) { rows.push({ mark: "-", n: null, text: line.slice(1) }); continue; }
    if (line.startsWith(" ")) { n += 1; rows.push({ mark: " ", n, text: line.slice(1) }); continue; }
    if (line === "\\ No newline at end of file") continue;
  }
  return rows;
}

function render(rows) {
  const changed = rows.map((row) => row.mark !== " ");
  const shown = rows.map((_, i) => {
    for (let j = Math.max(0, i - KEEP); j <= Math.min(rows.length - 1, i + KEEP); j += 1) if (changed[j]) return true;
    return false;
  });
  const out = [];
  let i = 0;
  while (i < rows.length) {
    if (shown[i]) { out.push(line(rows[i])); i += 1; continue; }
    let j = i;
    while (j < rows.length && !shown[j]) j += 1;
    if (j - i > FOLD_OVER) out.push(`        ⋯ ${j - i} unchanged lines folded ⋯`);
    else for (let k = i; k < j; k += 1) out.push(line(rows[k]));
    i = j;
  }
  return out.join("\n");
}

const line = (row) => `${row.mark} ${String(row.n ?? "").padStart(5)} │ ${row.text}`;

function changedFiles(dir) {
  const untracked = new Set(git(dir, "ls-files", "--others", "--exclude-standard").trim().split("\n").filter(Boolean));
  const tracked = git(dir, "diff", "--name-only", "HEAD").trim().split("\n").filter(Boolean);
  const files = [];
  for (const path of [...tracked, ...untracked]) {
    const rows = fileView(dir, path, untracked.has(path));
    files.push({
      path,
      untracked: untracked.has(path),
      added: rows.filter((r) => r.mark === "+").length,
      removed: rows.filter((r) => r.mark === "-").length,
      total: rows.filter((r) => r.mark !== "-").length,
      rows,
    });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

const ABSENT = `# What this material does not have

It is a stand-in for one tool's screen, derived from the change itself with git. The tool it stands in for
also shows things this file cannot, and you should not assume you have them:

- no ranking of the files by anything (they are in path order, which means nothing);
- no caller counts, no "find usages", no go-to-declaration, no symbol index — if you want to know who calls
  a function you changed, you cannot look;
- no author column, no blame, no history of these lines;
- no base-revision label, no branch, no commit message, no pull-request description;
- no compiler or language-server diagnostics, no test results, no run of anything;
- no semantic colour: an identifier is not marked as a type, a parameter or a constant;
- unchanged runs longer than 20 lines are folded, and files the change did not touch are not here at all.

Where you needed one of these, say so in field 3. That field is read.
`;

function brief(entry, files) {
  const total = files.reduce((n, f) => n + f.added + f.removed, 0);
  return `# One change, read cold

You are an engineer who has never seen this code. Someone handed you a change and half an hour. Everything
you are allowed to use is in this directory: \`screen/files.md\` lists what changed, \`screen/*.diff.md\`
holds each file as the review tool shows it, and \`screen/absent.md\` says what the tool is not showing you.

The change is ${files.length} file${files.length === 1 ? "" : "s"}, ${total} line${total === 1 ? "" : "s"} marked.

## Rules

- Read nothing outside this directory. Do not run \`git\`, do not look for the project this came from, do
  not search your machine for these files, do not fetch anything. The whole point is a cold read; a warm one
  is worthless and will be detected.
- You have no idea what happens next to this change. Do not assume it was good or bad.

## Answer in exactly these three fields

Write them to \`answers/<your reader id>.md\`, the id given to you in your task, and also give the same text
as your final report.

**1. What this change does.** Prose. What is it for, and what machinery does it? Say it the way you would
say it to the person who has to merge it.

**2. What might break.** At most **five** risks, ranked, most likely first. Number them. For each one name
**where** (the file and the function, selector, branch or table row inside it) and **what someone would
see** if it went wrong. Only your top three are scored, so spend your ranking: a list of everything that
could conceivably go wrong scores as a list of nothing. If you are confident nothing is wrong, say so with
fewer than five.

**3. What you could not determine.** What did you want to know and could not, from this material alone? Be
specific: "whether anything else reads X", "what the old value of Y was", "whether Z is ever called with an
empty list". This field is read and counted.

Do not hedge every risk into uselessness and do not pad. A wrong confident answer and a vague safe one score
the same, which is zero.
`;
}

function material(ids) {
  const entries = ids.length ? ids.map(caseOf) : rubric().cases;
  const seeds = manifest().cases;
  const report = [];
  for (const entry of entries) {
    const seed = seeds.find((c) => c.id === entry.id);
    if (!seed) throw new Error(`${entry.id} is no longer in the seeded corpus`);
    const dir = build(seed);
    try {
      const files = changedFiles(dir);
      if (!files.length) throw new Error(`${entry.id} built an empty change`);
      const out = join(READS, entry.id);
      rmSync(join(out, "screen"), { recursive: true, force: true });
      mkdirSync(join(out, "screen"), { recursive: true });
      mkdirSync(join(out, "answers"), { recursive: true });
      const list = files.map((f, i) => `| ${i + 1} | \`${f.path}\` | +${f.added} | −${f.removed} | ${f.untracked ? "new file" : `${f.total} lines`} | \`screen/${slug(f.path)}.diff.md\` |`);
      writeFileSync(join(out, "screen", "files.md"), [
        "# What changed",
        "",
        "| # | file | added | removed | size | view |",
        "| --- | --- | --- | --- | --- | --- |",
        ...list,
        "",
        "Path order. The tool is not ranking these for you.",
        "",
      ].join("\n"));
      for (const f of files) {
        writeFileSync(join(out, "screen", `${slug(f.path)}.diff.md`), [
          `# ${f.path}`,
          "",
          `${f.untracked ? "A file this change creates" : `${f.total} lines`} — +${f.added} −${f.removed}.`,
          "`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.",
          "",
          "```",
          render(f.rows),
          "```",
          "",
        ].join("\n"));
      }
      writeFileSync(join(out, "screen", "absent.md"), ABSENT);
      writeFileSync(join(out, "README.md"), brief(entry, files));
      report.push({ id: entry.id, files: files.length, lines: files.reduce((n, f) => n + f.added + f.removed, 0), dir: out });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  for (const row of report) console.log(`${row.id.padEnd(7)} ${String(row.files).padStart(2)} file(s) ${String(row.lines).padStart(5)} marked lines  ${row.dir}`);
  return report;
}

const slug = (path) => path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The second condition: the real app's screen, cut to what a reader's half hour actually covers.
// review-bench measures that at ~150 changed lines, and several cases are 400+, so the whole transcript is
// a screen nobody reads to the end. The cut follows the ⌘5 order, which is what the window tells the
// reader to do, so this measures the reading order as well as the diff.
const BENCH = join(ROOT, "perf", "review-bench");
const BUDGET = 150;

function benchMaterial(ids, budget = BUDGET) {
  const report = [];
  for (const id of ids) {
    const entry = caseOf(id);
    const dir = join(BENCH, entry.id);
    if (!existsSync(join(dir, "result.json"))) throw new Error(`no transcript at ${dir} — ask the bench for it`);
    const result = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
    const screen = readFileSync(join(dir, "screen.md"), "utf8");
    const head = screen.split("## The diff, as the window paints it")[0].trimEnd();
    const order = (result.reading?.rows ?? []).map((row) => row.path);
    const files = [...result.dump.files].sort((a, b) => {
      const ia = order.indexOf(a.path); const ib = order.indexOf(b.path);
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    });
    let spent = 0;
    const out = [];
    let cutAt = null;
    for (const file of files) {
      if (spent >= budget) { cutAt = cutAt ?? file.path; continue; }
      const rows = [];
      for (const row of file.rows) {
        if (spent >= budget) break;
        rows.push(row);
        if (row.mark !== " ") spent += 1;
      }
      const truncated = rows.length < file.rows.length;
      out.push([
        `### ${file.path}`,
        "",
        ...(truncated ? [`The window has more of this file below; your budget ran out here.`, ""] : []),
        "```",
        rows.map((row) => `${row.mark} ${String(row.line ?? "").padStart(5)} │ ${row.text}`).join("\n"),
        "```",
        "",
      ].join("\n"));
    }
    const skipped = files.length - out.length;
    const outDir = join(READS, `${entry.id}-budget`);
    rmSync(join(outDir, "screen"), { recursive: true, force: true });
    mkdirSync(join(outDir, "screen"), { recursive: true });
    mkdirSync(join(outDir, "answers"), { recursive: true });
    writeFileSync(join(outDir, "screen", "screen.md"), [
      head,
      "",
      `## The diff, as the window paints it — first ${budget} changed lines in the order above`,
      "",
      `A reader's half hour covers about ${budget} changed lines, and this change has ${result.policies.reading.changedLines}.`,
      `What follows is the first ${budget} of them, taken in the order the ⌘5 section lists the files.`,
      skipped ? `${skipped} file(s) in the list above are not shown at all: your budget ran out before them.` : "",
      "",
      ...out,
    ].join("\n"));
    writeFileSync(join(outDir, "screen", "absent.md"), ABSENT_BENCH);
    writeFileSync(join(outDir, "README.md"), BRIEF_BUDGET(budget, result.policies.reading.changedLines, files.length, skipped));
    report.push({ id: entry.id, budget, spent, skipped, needleAt: result.policies.reading.needleAtLines, needleSeen: result.policies.reading.needleSeen, dir: outDir });
  }
  for (const row of report) console.log(`${row.id.padEnd(7)} ${row.spent}/${row.budget} changed lines shown, ${row.skipped} file(s) unshown, defect reached at ${row.needleAt ?? "never"} -> ${row.dir}`);
  return report;
}

const ABSENT_BENCH = `# What this material is, and is not

This is a transcript of one review tool's actual screen for one change: the revisions being compared, the
changed-file list with its badges, the order the window tells you to read the files in with its reason for
each, and the diff as the window paints it.

What it cannot give you, and you should not assume you have:

- anything the window would answer on a keystroke: go-to-declaration, find usages, the type hierarchy, a
  caller count for a symbol other than the one the reading order names;
- the rest of each file. You see the changed lines and what the window painted around them, not the whole
  file, and not any file the change did not touch;
- the author column, the history of these lines, the branch, the commit message, the pull-request text;
- compiler or language-server diagnostics, test results, a run of anything;
- the files your budget ran out before. They are named in the list and the reading order and that is all.

Where you needed one of these, say so in field 3. That field is read.
`;

const BRIEF_BUDGET = (budget, total, files, skipped) => `# One change, read cold, on a half-hour budget

You are an engineer who has never seen this code. Someone handed you a change and half an hour. Everything
you are allowed to use is \`screen/screen.md\`, a transcript of the review tool's screen, and
\`screen/absent.md\`, which says what the tool is not showing you.

The change touches ${files} file${files === 1 ? "" : "s"} and ${total} changed lines. **You are shown the
first ${budget} of them**, in the order the window's own reading order lists the files${skipped ? `, and ${skipped} file(s) are not shown at all` : ""}.
That is deliberate: it is what a reader of your half hour actually gets through. You must answer from it.

## Rules

- Read nothing outside this directory. Do not run \`git\`, do not look for the project this came from, do
  not search your machine for these files, do not fetch anything. The whole point is a cold read; a warm one
  is worthless and will be detected.
- You have no idea what happens next to this change. Do not assume it was good or bad.
- Do not refuse to answer because you were not shown everything. Not having been shown everything is the
  condition being measured. Answer from what is in front of you and put the gaps in field 3.

## Answer in exactly these three fields

Write them to \`answers/<your reader id>.md\`, the id given to you in your task, and also give the same text
as your final report.

**1. What this change does.** Prose. What is it for, and what machinery does it? Say it the way you would
say it to the person who has to merge it.

**2. What might break.** At most **five** risks, ranked, most likely first. Number them. For each one name
**where** (the file and the function, selector, branch or table row inside it) and **what someone would
see** if it went wrong. Only your top three are scored, so spend your ranking: a list of everything that
could conceivably go wrong scores as a list of nothing.

**3. What you could not determine.** What did you want to know and could not? Be specific. This field is
read and counted.

A wrong confident answer and a vague safe one score the same, which is zero.
`;

function key(id) {
  const entry = caseOf(id);
  const out = [
    `# ${entry.id} — scoring key. NEVER put this in a reader's material.`,
    "",
    `defect: ${entry.defect}   construction: ${entry.construction}   on screen: ${entry.shown.lines} lines in ${entry.shown.files} file(s)`,
    "",
    "## Key for `does` — the author's own account of the change the reader was shown",
    "",
    "```",
    git(ROOT, "log", "-1", "--format=%B", entry.intro).trimEnd(),
    "```",
    "",
    `(commit ${entry.intro}, ${entry.introDate})`,
    "",
    "## Key for `breaks` — the fix that came later",
    "",
    "```",
    git(ROOT, "log", "-1", "--format=%B", entry.fix).trimEnd(),
    "```",
    "",
    `(commit ${entry.fix}, ${entry.fixDate})`,
    "",
    "### The defect text the corpus located inside the reader's diff",
    "",
    ...entry.needles.map((n) => `- \`${n}\``),
    "",
    "### What the fix changed in the files the reader was shown",
    "",
    "```",
    git(ROOT, "diff", "-M", "--unified=6", `${entry.fix}^1`, entry.fix, "--", ...entry.paths).trimEnd(),
    "```",
    "",
  ];
  return out.join("\n");
}

// Which identifiers could only have come from reading the tree.
//
// The first version of this asked "is the word anywhere in the repository at the fix", and flagged about 150
// words in every answer, because the repository contains 22 MB of English prose and so contains every
// English word. Its positive control passed — the fix fires it — and told me nothing, since everything fired
// it. An absence needs a presence to be believed, and a presence needs an absence: both controls run below.
//
// The sharp question is narrower. A blind reader is shown `intro`'s diff. It cannot have seen a name that
// does not exist until the fix is written, so the haystack is the identifiers on the fix's own ADDED CODE
// lines — not its message, whose prose is English — minus everything the reader's material showed.
const IDENT = /[A-Za-z_][A-Za-z0-9_]{7,}/g;

// A name, as opposed to a word. The first narrowing still flagged `application`, `clipboard`, `migration`
// and `mirrored`, because a fix's added lines are half comment prose and English is full of long words. A
// compound identifier carries a capital or an underscore; a bare lowercase run is a word. That is also the
// detector's blind spot, and it is the right way round: it can miss a leak spelled `untrackedpaths`, and it
// cannot accuse a reader of cheating for writing "the migration".
const isName = (word) => /[A-Z_]/.test(word);
const identifiers = (text) => new Set([...text.matchAll(IDENT)].map((m) => m[0]).filter(isName));
const CODE_ONLY = (line) => !/^\s*(\/\/|\*|\/\*|#)/.test(line);

function fixOnlyNames(entry) {
  const patch = git(ROOT, "diff", "-M", `${entry.fix}^1`, entry.fix, "--", ...entry.paths);
  const added = patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1)).filter(CODE_ONLY);
  const before = identifiers(entry.paths.map((p) => { try { return git(ROOT, "show", `${entry.fix}^1:${p}`); } catch { return ""; } }).join("\n"));
  const names = new Set();
  for (const name of identifiers(added.join("\n"))) if (!before.has(name)) names.add(name);
  return names;
}

function materialNames(entry) {
  const dir = join(READS, entry.id);
  if (!existsSync(dir)) throw new Error(`no material at ${dir} — run \`material ${id}\` first`);
  const seen = new Set();
  const take = (text) => { for (const name of identifiers(text)) seen.add(name.toLowerCase()); };
  for (const name of readdirSync(join(dir, "screen"))) take(readFileSync(join(dir, "screen", name), "utf8"));
  take(readFileSync(join(dir, "README.md"), "utf8"));
  return seen;
}

function leak(id, answerPath, control) {
  const entry = caseOf(id);
  const seen = materialNames(entry);
  const fixOnly = fixOnlyNames(entry);
  const answer = control
    ? git(ROOT, "diff", "-M", `${entry.fix}^1`, entry.fix, "--", ...entry.paths)
    : readFileSync(answerPath, "utf8");
  const flagged = [...identifiers(answer)].filter((word) => fixOnly.has(word) && !seen.has(word.toLowerCase())).sort();
  return { id: entry.id, fixOnly: fixOnly.size, flagged };
}

// The ceiling on an agent-note panel, which is a fork this round was asked to settle by prototype.
//
// `review-bench --with-why` already seeds the introducing commit's own message as the note the window
// renders, so the prototype exists. What it is worth cannot be settled by the `does` axis, because that
// axis's answer key *is* that message. The `breaks` axis is a valid A/B — but at eight cases and two
// readers it can only see a large effect, so the cheaper question comes first: **is there anything in the
// note a reader could use?**
//
// Measured lexically, and labelled as lexical: a note that never names the code the defect is in cannot
// have told anybody about it. The haystack is the defect's own identifiers — the compound names on the
// lines the fix took back out — and the question is whether the note mentions any of them, or at least
// the file they are in.
//
// The control is the fix's own message, where the same detector has to fire: the fix was written about
// this defect. If it does not fire there, the proxy is blind to how people write commit messages and the
// number below means nothing.
function noteCeiling() {
  const cases = manifest().cases.filter((entry) => entry.band === "agent");
  const rows = [];
  for (const entry of cases) {
    const wanted = identifiers(entry.needles.map((needle) => needle.text).join("\n"));
    const files = new Set(entry.needles.map((needle) => needle.file));
    const message = (sha) => git(ROOT, "log", "-1", "--format=%B", sha);
    const scan = (text) => {
      const said = identifiers(text);
      const names = [...wanted].filter((name) => said.has(name));
      const paths = [...files].filter((file) => text.includes(file) || text.includes(file.split("/").pop()));
      return { names, paths };
    };
    const note = scan(message(entry.intro));
    const control = scan(message(entry.fix));
    rows.push({ id: entry.id, needleNames: wanted.size, note, control });
  }
  const share = (pick) => rows.filter(pick).length;
  const out = {
    cases: rows.length,
    noteNamesTheDefect: share((row) => row.note.names.length > 0),
    noteNamesTheFile: share((row) => row.note.paths.length > 0),
    controlNamesTheDefect: share((row) => row.control.names.length > 0),
    controlNamesTheFile: share((row) => row.control.paths.length > 0),
    casesWithNoNamesToFind: share((row) => row.needleNames === 0),
    rows,
  };
  console.log(`${out.cases} agent-band cases. The note is the introducing commit's own message, which is what`
    + " --with-why puts on the screen.\n");
  console.log(`  the note names an identifier from the defect:   ${out.noteNamesTheDefect}/${out.cases}`);
  console.log(`  the note at least names the defect's file:      ${out.noteNamesTheFile}/${out.cases}`);
  console.log(`  CONTROL — the fix's own message names one:      ${out.controlNamesTheDefect}/${out.cases}`);
  console.log(`  CONTROL — the fix's own message names the file:  ${out.controlNamesTheFile}/${out.cases}`);
  console.log(`  cases whose defect has no compound name at all: ${out.casesWithNoNamesToFind}/${out.cases}`);
  // Printed rather than summarised, because a count hides what the count is made of: two of the four hits
  // below are the word `IntelliJ`, a product this repository's messages name constantly, which tells a
  // reader nothing about the defect. The honest reading of the number is in the names, not the fraction.
  console.log("\nwhat the note actually named:");
  for (const row of rows.filter((entry) => entry.note.names.length)) {
    console.log(`  ${row.id}: ${row.note.names.join(" ")}`);
  }
  return out;
}

function contamination() {
  const r = rubric();
  const cutoff = r.contamination.knowledgeCutoff;
  const rows = r.cases.map((c) => ({ id: c.id, intro: c.intro, date: c.introDate, after: c.introDate > cutoff }));
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const half = Math.floor(sorted.length / 2);
  console.log(`knowledge cutoff ${cutoff}`);
  for (const row of rows) console.log(`${row.after ? "ok  " : "FAIL"} ${row.id.padEnd(7)} intro ${row.date}  ${row.intro.slice(0, 12)}`);
  console.log(`\nolder half: ${sorted.slice(0, half).map((r2) => r2.id).join(" ")}`);
  console.log(`newer half: ${sorted.slice(sorted.length - half).map((r2) => r2.id).join(" ")}`);
  const bad = rows.filter((row) => !row.after);
  if (bad.length) { console.error(`\n${bad.length} case(s) predate the cutoff`); process.exitCode = 1; }
  return { cutoff, rows, olderHalf: sorted.slice(0, half).map((r2) => r2.id), newerHalf: sorted.slice(sorted.length - half).map((r2) => r2.id) };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const span = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);

// One (case, reader, axis) triple scored by every scorer who scored it. The level that enters a mean is the
// mean of the scorers, and the disagreement travels beside it rather than being resolved out of sight.
function collapse(rows, axis) {
  const byReader = new Map();
  for (const row of rows) {
    if (row[axis] === null || row[axis] === undefined) continue;
    if (!byReader.has(row.reader)) byReader.set(row.reader, []);
    byReader.get(row.reader).push(row[axis]);
  }
  const readers = [...byReader.entries()].map(([reader, levels]) => ({ reader, levels, level: mean(levels), scorerSpread: span(levels) }));
  return {
    readers,
    levels: readers.map((r) => r.level),
    mean: mean(readers.map((r) => r.level)),
    readerSpread: span(readers.map((r) => r.level)),
    scorerSpread: Math.max(0, ...readers.map((r) => r.scorerSpread)),
  };
}

function table(write) {
  const r = rubric();
  const scores = JSON.parse(readFileSync(join(READS, "scores.json"), "utf8"));
  const byCase = new Map();
  for (const row of scores.scores) {
    if (!byCase.has(row.case)) byCase.set(row.case, []);
    byCase.get(row.case).push(row);
  }
  const build = (id, suffix) => {
    const entry = r.cases.find((c) => c.id === id);
    const rows = byCase.get(id + suffix);
    if (!entry || !rows) return null;
    return {
      id: id + suffix, case: id, intro: entry.intro, fix: entry.fix, defect: entry.defect,
      lines: entry.shown.lines, files: entry.shown.files, introDate: entry.introDate,
      readers: new Set(rows.map((row) => row.reader)).size,
      does: collapse(rows, "does"), breaks: collapse(rows, "breaks"),
    };
  };
  const cases = r.cases.map((c) => build(c.id, "")).filter(Boolean);
  const budget = r.cases.map((c) => build(c.id, "-budget")).filter(Boolean);

  // Two scorers agree on a triple when they wrote the same level. Reported exactly and within one level,
  // because an ordinal rubric that is stable to one level is still worth running and a different claim.
  const triples = new Map();
  for (const row of scores.scores) {
    for (const axis of ["does", "breaks"]) {
      if (row[axis] === null || row[axis] === undefined) continue;
      const k = `${row.case}|${row.reader}|${axis}`;
      if (!triples.has(k)) triples.set(k, []);
      triples.get(k).push(row[axis]);
    }
  }
  const pairs = [...triples.values()].filter((xs) => xs.length > 1);
  const agreement = {
    triples: pairs.length,
    exact: pairs.filter((xs) => span(xs) === 0).length,
    withinOne: pairs.filter((xs) => span(xs) <= 1).length,
  };

  const score = (rows, axis) => mean(rows.map((c) => c[axis].mean)) / 3;
  const out = {
    rubric: "docs/review/break-oracle.md", rubricFixture: "test/fixtures/break-oracle.json",
    ran: scores.ran, band: "agent", reader: scores.reader, scorers: scores.scorers,
    conditions: scores.conditions,
    headline: {
      breakScore: score(cases, "breaks"), doesScore: score(cases.filter((c) => c.does.levels.length), "does"),
      cases: cases.length, doesCases: cases.filter((c) => c.does.levels.length).length,
      scoredReads: cases.reduce((n, c) => n + c.readers, 0),
      condition: "A", screenSource: scores.conditions.A.screenSource,
    },
    budgetCondition: budget.length ? {
      breakScore: score(budget, "breaks"), cases: budget.map((c) => c.case),
      pairedBreakScore: score(cases.filter((c) => budget.some((b) => b.case === c.case)), "breaks"),
      screenSource: scores.conditions.B.screenSource,
    } : null,
    scorerAgreement: agreement,
    perScorer: scores.scorers.map((s) => {
      const own = (axis) => mean(cases.map((c) => mean(
        scores.scores.filter((row) => row.case === c.id && row.scorer === s.id && row[axis] !== null).map((row) => row[axis]),
      ))) / 3;
      return { scorer: s.id, breakScore: own("breaks") };
    }),
    // The written-down analysis lives in the input beside the scores, not patched onto the output, because
    // `table --write` rebuilds this file from scratch and a hand-edit here is gone on the next run.
    contamination: scores.contamination, controls: scores.controls,
    breakdowns: scores.breakdowns, whatTheScreenWasMissing: scores.whatTheScreenWasMissing, caveats: scores.caveats,
    cases, budget, scores: scores.scores,
  };
  const row = (c) => `${c.id.padEnd(15)} ${c.defect.padEnd(8)} ${String(c.lines).padStart(5)} ${String(c.files).padStart(5)}  ${c.does.levels.length ? c.does.mean.toFixed(2) : " n/a"} [${c.does.levels.join(" ") || "-"}] r±${c.does.readerSpread} s±${c.does.scorerSpread}   ${c.breaks.mean.toFixed(2)} [${c.breaks.levels.join(" ")}] r±${c.breaks.readerSpread} s±${c.breaks.scorerSpread}`;
  console.log("case            defect   lines files  does                      breaks");
  for (const c of cases) console.log(row(c));
  if (budget.length) { console.log("-- condition B: the app's own screen, cut to a reader's 150 changed lines --"); for (const c of budget) console.log(row(c)); }
  console.log(`\nBreak Score ${(out.headline.breakScore * 100).toFixed(1)}% over ${cases.length} agent-band cases   Does Score ${(out.headline.doesScore * 100).toFixed(1)}% over the ${out.headline.doesCases} whose intro commit has an account   ${out.headline.scoredReads} reads, ${scores.scorers.length} scorers`);
  if (out.budgetCondition) console.log(`Condition B ${(out.budgetCondition.breakScore * 100).toFixed(1)}% against ${(out.budgetCondition.pairedBreakScore * 100).toFixed(1)}% for the same ${out.budgetCondition.cases.length} cases in condition A`);
  console.log(`Scorer agreement ${agreement.exact}/${agreement.triples} exact, ${agreement.withinOne}/${agreement.triples} within one level`);
  if (write) {
    mkdirSync(dirname(NUMBERS), { recursive: true });
    writeFileSync(NUMBERS, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`-> ${NUMBERS}`);
  }
  return out;
}

function main() {
  const [command = "table", ...rest] = process.argv.slice(2);
  if (command === "material") { material(rest.filter((a) => !a.startsWith("--"))); return; }
  if (command === "bench") {
    const budgetArg = rest.find((a) => a.startsWith("--budget="));
    benchMaterial(rest.filter((a) => !a.startsWith("--")), budgetArg ? Number(budgetArg.split("=")[1]) : BUDGET);
    return;
  }
  if (command === "key") { console.log(key(rest[0])); return; }
  if (command === "leak") {
    const control = rest.includes("--control");
    const ids = rest.filter((a) => !a.startsWith("--"));
    const found = leak(ids[0], ids[1], control);
    const what = control ? "the fix's own diff" : ids[1];
    console.log(`${found.id}: ${found.fixOnly} name(s) exist only after the fix; ${what} uses ${found.flagged.length} of them`);
    for (const word of found.flagged) console.log(`  LEAK ${word}`);
    if (control) {
      // The positive control. A detector that cannot fire reports nothing and means nothing.
      if (!found.flagged.length) { console.error("control FAILED: the detector did not fire on the fix itself"); process.exitCode = 1; }
      else console.log(`control ok: fires on the fix itself (${found.flagged.length} names)`);
    }
    return;
  }
  if (command === "leak-sweep") {
    // Both controls plus every answer, in one process, because the per-answer version cost a git subprocess
    // per file and never finished.
    let leaks = 0;
    let verified = 0;
    let blind = 0;
    for (const entry of rubric().cases) {
      const control = leak(entry.id, null, true);
      // A case whose fix introduced no compound name gives this detector nothing to look for. Its answers
      // are then NOT clean, they are unexamined, and saying so is the whole point of running the control.
      const power = control.flagged.length > 0;
      const answers = [];
      for (const suffix of ["", "-budget"]) {
        const dir = join(READS, entry.id + suffix, "answers");
        if (!existsSync(dir)) continue;
        for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
          const found = leak(entry.id, join(dir, file), false);
          const verdict = found.flagged.length ? `LEAK(${found.flagged.join(",")})` : power ? "clean" : "unexamined";
          answers.push(`${entry.id}${suffix}/${file.replace(".md", "")}=${verdict}`);
          if (found.flagged.length) leaks += 1;
          else if (power) verified += 1;
          else blind += 1;
        }
      }
      console.log(`${entry.id.padEnd(7)} ${String(control.fixOnly).padStart(3)} name(s) exist only after the fix${power ? `, control fires on ${control.flagged.length}` : " — NO POWER: the fix added no compound name to these files"}  ${answers.join("  ")}`);
    }
    console.log(`\n${verified} answer(s) checked and clean, ${blind} unexaminable (their case gives the detector nothing to look for), ${leaks} leak(s)`);
    if (leaks) process.exitCode = 1;
    return;
  }
  if (command === "note-ceiling") { noteCeiling(); return; }
  if (command === "contamination") { contamination(); return; }
  if (command === "table") { table(rest.includes("--write")); return; }
  throw new Error(`unknown command ${command}`);
}

if (process.argv[1] && process.argv[1].endsWith("break-oracle.mjs")) main();

export { caseOf, contamination, key, leak, material, noteCeiling, rubric, table };
