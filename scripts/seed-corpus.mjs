// A corpus of diffs that each hide a defect a real review of this repository missed.
//
// Nothing here is stored as a patch. A fix commit F deleted the lines that were the defect; blaming those
// lines at F~1 names the commit I that wrote them, and I's diff is the diff a reviewer actually read and
// signed off. So a case is derived from this repository's own history every time it is built, and the
// manifest holds only the identifiers plus the exact text that has to show up in the diff.
//
//   node scripts/seed-corpus.mjs derive [--write]   re-derive the candidate cases from git
//   node scripts/seed-corpus.mjs list [--json]      what the manifest holds
//   node scripts/seed-corpus.mjs build <id>         materialise one throwaway repository, print its path
//   node scripts/seed-corpus.mjs check [--json]     build every case and run its positive control
//
// `build` leaves the repository behind on purpose (review:bench and a human both want to open it); every
// other command removes what it made. KAKAPO_SEED_KEEP=1 keeps a checked case for inspection.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const MANIFEST = join(ROOT, "test", "fixtures", "seeded-defects.json");

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
const gitOk = (cwd, ...args) => {
  try { return git(cwd, ...args); } catch { return null; }
};

// A line worth naming as the defect. `}` and `});` are the same text in a thousand places, so a control
// built on one of them passes against any diff and proves nothing.
function substantial(line) {
  const text = line.trim();
  if (text.length < 14) return false;
  if (/^[)}\]{;,]+$/.test(text)) return false;
  return true;
}

const CODE = /^(src|scripts|bin)\/.*\.(ts|js|cts|mjs|css)$/;
// The reading order refuses two whole classes of changed file: `readingProductionPaths` drops every test
// and every document before it ranks anything. A corpus built only from `CODE` can measure what that
// saves a reader and can never measure what it costs them, because no case can put its defect inside a
// file the panel will not show. These are tried only where `CODE` finds nothing, so every case the corpus
// already held stays exactly as it was.
const REFUSED = /^(test|tests|docs)\/.*\.(ts|js|cts|mjs|md)$|^[^/]*\.md$|\.test\.(ts|js|mjs)$/;

function scopeOf(path) {
  if (CODE.test(path)) return "production";
  if (/\.md$/.test(path)) return "prose";
  return "test";
}

// One reader of "what this commit changed". `git show` answers nothing at all for a merge commit, and this
// history has five of them; a probe built on it reported "the fix touched no code file" for a 34-file
// change and would have thrown four real cases away. Diffing against the first parent answers for a merge
// and for an ordinary commit alike.
export function patchOf(repo, sha, context, paths = []) {
  const only = paths.length ? ["--", ...paths] : [];
  return git(repo, "diff", "-M", `--unified=${context}`, `${sha}^1`, sha, ...only);
}

export function patchTouches(repo, sha) {
  return git(repo, "diff", "--name-only", "-M", `${sha}^1`, sha).trim().split("\n").filter(Boolean);
}

// The old-side line numbers and texts a commit deleted, per file.
export function deletedLines(repo, sha, paths = []) {
  const patch = patchOf(repo, sha, 0, paths);
  const out = new Map();
  let file = null;
  let oldLine = 0;
  for (const line of patch.split("\n")) {
    let m;
    if ((m = /^--- a\/(.*)$/.exec(line))) { file = m[1]; continue; }
    if (/^--- \/dev\/null/.test(line)) { file = null; continue; }
    if (/^\+\+\+ /.test(line)) continue;
    if ((m = /^@@ -(\d+)(?:,\d+)? \+/.exec(line))) { oldLine = Number(m[1]); continue; }
    if (!file) continue;
    if (line.startsWith("-")) {
      if (!out.has(file)) out.set(file, []);
      out.get(file).push({ line: oldLine, text: line.slice(1) });
      oldLine += 1;
    }
  }
  return out;
}

// The old-side context lines sitting against what a commit added, per file. A fix that only adds — the
// missing guard, the case nobody handled — deletes no text, so there is nothing of the defect to look for
// in a diff. What it does have is a place: the lines its hunks were wedged between. Those lines were
// written by the commit whose review let the guard be missing, and they are present in that commit's diff.
export function contextOfAdditions(repo, sha, paths = []) {
  const patch = patchOf(repo, sha, 3, paths);
  const out = new Map();
  let file = null;
  let oldLine = 0;
  let hunk = null;
  const flush = () => {
    if (!hunk || !hunk.added || !file) { hunk = null; return; }
    if (!out.has(file)) out.set(file, []);
    for (const row of hunk.context) out.get(file).push(row);
    hunk = null;
  };
  for (const line of patch.split("\n")) {
    let m;
    if ((m = /^--- a\/(.*)$/.exec(line))) { flush(); file = m[1]; continue; }
    if (/^--- \/dev\/null/.test(line)) { flush(); file = null; continue; }
    if (/^\+\+\+ /.test(line)) continue;
    if ((m = /^@@ -(\d+)(?:,\d+)? \+/.exec(line))) { flush(); oldLine = Number(m[1]); hunk = { added: false, context: [] }; continue; }
    if (!file || !hunk) continue;
    if (line.startsWith("+")) { hunk.added = true; continue; }
    if (line.startsWith("-")) { oldLine += 1; continue; }
    if (line.startsWith(" ")) { hunk.context.push({ line: oldLine, text: line.slice(1) }); oldLine += 1; continue; }
  }
  flush();
  return out;
}

// A line the fix deleted and wrote again is not the defect. `12c71f0` moved a function's body into a new
// helper while it added the branch that was missing; blame attributes those lines to the commit that first
// wrote them, and a case built on them claims a defect text the fix never took away.
//
// Counted per file, from the two blobs, and not per line: asking git twice for every deleted line turned a
// four-minute derive into one that never finished, because a merge commit deletes thousands of them and a
// process start costs 170ms here.
function lineCounts(repo, rev, file) {
  const blob = gitOk(repo, "show", `${rev}:${file}`);
  const counts = new Map();
  if (blob === null) return counts;
  for (const row of blob.split("\n")) counts.set(row, (counts.get(row) ?? 0) + 1);
  return counts;
}

export function removedByFix(repo, fix, file, texts) {
  const before = lineCounts(repo, `${fix}^1`, file);
  const after = lineCounts(repo, fix, file);
  return texts.filter((text) => (after.get(text) ?? 0) < (before.get(text) ?? 0));
}

function blameCommit(repo, sha, file, line) {
  const answer = gitOk(repo, "blame", "-l", "--root", `-L${line},${line}`, `${sha}~1`, "--", file);
  if (!answer) return null;
  const m = /^([0-9a-f]{40})/.exec(answer);
  return m ? m[1] : null;
}

// Every commit whose subject carries a pull-request number: this repository squash-merges, so that is the
// set of changes a review signed off on.
function mergedCommits(repo) {
  return git(repo, "log", "--format=%H%x00%s%x00%ad", "--date=short").trim().split("\n")
    .map((row) => { const [sha, subject, date] = row.split("\0"); return { sha, subject, date }; })
    .filter((row) => /\(#\d+\)/.test(row.subject));
}

export function derive(repo = ROOT) {
  const cases = [];
  const rejected = [];
  for (const fix of mergedCommits(repo)) {
    const pr = Number(/\(#(\d+)\)/.exec(fix.subject)[1]);
    // A defect that is wrong code has text; a defect that is missing code has only a place. Both are read
    // off the same fix, and which one this is decides what the control looks for. Wrong-code is tried
    // first and only counts where the fix really took the text away.
    const removed = new Map();
    for (const [file, lines] of deletedLines(repo, fix.sha)) {
      if (!CODE.test(file)) continue;
      const candidates = lines.filter((hit) => substantial(hit.text));
      if (!candidates.length) continue;
      const gone = new Set(removedByFix(repo, fix.sha, file, candidates.map((hit) => hit.text)));
      const kept = candidates.filter((hit) => gone.has(hit.text));
      if (kept.length) removed.set(file, kept);
    }
    let code = [...removed];
    let omission = false;
    if (!code.length) {
      code = [...contextOfAdditions(repo, fix.sha)].filter(([file]) => CODE.test(file));
      omission = true;
    }
    if (!code.length) {
      // A defect the reading order would refuse to rank at all. Same derivation, different acceptance.
      const refusedRemoved = new Map();
      for (const [file, lines] of deletedLines(repo, fix.sha)) {
        if (!REFUSED.test(file)) continue;
        const candidates = lines.filter((hit) => substantial(hit.text));
        if (!candidates.length) continue;
        const gone = new Set(removedByFix(repo, fix.sha, file, candidates.map((hit) => hit.text)));
        const kept = candidates.filter((hit) => gone.has(hit.text));
        if (kept.length) refusedRemoved.set(file, kept);
      }
      code = [...refusedRemoved];
      omission = false;
      if (!code.length) {
        code = [...contextOfAdditions(repo, fix.sha)].filter(([file]) => REFUSED.test(file));
        omission = true;
      }
    }
    if (!code.length) {
      // Before believing "no code to work with", say what the fix did touch. An empty answer here is this
      // script failing to read a patch, not a fact about the history, and the two look identical in a count.
      const touchedByFix = patchTouches(repo, fix.sha);
      const why = !touchedByFix.length
        ? "TOOL: the deriver read an empty patch for this commit"
        : touchedByFix.some((file) => CODE.test(file))
          ? `the fix only created code files (${touchedByFix.filter((f) => CODE.test(f)).join(", ")}), so the defect has neither text nor a place in existing code`
          : `the fix changed no code file, only ${touchedByFix.slice(0, 4).join(", ")}`;
      rejected.push({ pr, fix: fix.sha, why });
      continue;
    }

    // Which commit wrote the deleted lines. One fix can be two fixes; the commit that owns the most of them
    // is the one whose review missed the most, and a case is built from that one alone.
    const byIntro = new Map();
    for (const [file, lines] of code) {
      for (const hit of lines) {
        if (!substantial(hit.text)) continue;
        const intro = blameCommit(repo, fix.sha, file, hit.line);
        if (!intro) continue;
        if (!byIntro.has(intro)) byIntro.set(intro, []);
        byIntro.get(intro).push({ file, text: hit.text });
      }
    }
    if (!byIntro.size) { rejected.push({ pr, fix: fix.sha, why: `every ${omission ? "context" : "deleted"} code line is boilerplate blame cannot attribute` }); continue; }
    const ranked = [...byIntro].sort((a, b) => b[1].length - a[1].length);
    const [intro, needles] = ranked[0];
    const introSubject = gitOk(repo, "log", "-1", "--format=%s", intro)?.trim() ?? "";
    const introParent = gitOk(repo, "rev-parse", `${intro}~1`)?.trim();

    // The case is I's diff narrowed to the files the fix came back to. A reviewer of I saw more than this,
    // and the narrowing is what makes the case the size of one agent change rather than of a whole release.
    const touched = new Set(code.map(([file]) => file));
    const scope = scopeOf(needles[0] ? needles[0].file : [...touched][0] ?? "");
    const introFiles = introParent ? patchTouches(repo, intro) : [];
    const paths = introFiles.filter((file) => touched.has(file));
    const construction = introParent && paths.length ? (omission ? "omit" : "replay") : "undo";

    cases.push({
      id: `pr${pr}`,
      pr,
      title: fix.subject.replace(/\s*\(#\d+\)$/, ""),
      date: fix.date,
      fix: fix.sha,
      intro,
      introSubject,
      construction,
      defect: omission ? "missing" : "wrong",
      // production | test | prose — and the last two are the cases the reading order will not rank.
      scope,
      paths: construction === "undo" ? [...touched] : paths,
      needles: needles.filter((n) => construction === "undo" || paths.includes(n.file)).slice(0, 6),
    });
  }
  return { cases: cases.filter((c) => c.needles.length), rejected };
}

export function manifest() {
  return JSON.parse(readFileSync(MANIFEST, "utf8"));
}

// One throwaway repository holding the case's diff as uncommitted work, which is how an agent change
// arrives. A shared clone, so the whole history before the change is there for blame and ⌘9 without
// copying 22 MB of objects per case.
// `wide` shows the introducing commit's whole diff instead of narrowing it to the files the fix came back
// to. The narrow case is the size of one agent change, which is what the verb is about; the wide one is
// the only way to ask what this window's reading order does with a change that also touches tests, prose
// and renames, because the narrowing drops all three — `CODE` keeps only src, scripts and bin.
export function build(entry, repo = ROOT, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), `kakapo-seed-${entry.id}-`));
  rmSync(dir, { recursive: true, force: true });
  git(repo, "clone", "--shared", "--no-checkout", "--quiet", repo, dir);
  git(dir, "remote", "remove", "origin");
  git(dir, "config", "user.email", "seed@kakapo.test");
  git(dir, "config", "user.name", "kakapo seed");
  const paths = options.wide && entry.construction !== "undo" ? patchTouches(repo, entry.intro) : entry.paths;
  if (entry.construction !== "undo") {
    git(dir, "checkout", "--quiet", "--detach", `${entry.intro}~1`);
    const status = git(repo, "diff", "--name-status", `${entry.intro}~1`, entry.intro, "--", ...paths)
      .trim().split("\n").filter(Boolean)
      .map((row) => { const [state, ...rest] = row.split("\t"); return { state, path: rest[rest.length - 1] }; });
    for (const { state, path } of status) {
      if (state === "D") rmSync(join(dir, path), { force: true });
      else git(dir, "checkout", entry.intro, "--", path);
    }
    gitOk(dir, "reset", "--quiet");
  } else {
    git(dir, "checkout", "--quiet", "--detach", entry.fix);
    const patch = git(repo, "diff", "-M", `${entry.fix}^1`, entry.fix, "--", ...entry.paths);
    writeFileSync(join(dir, ".kakapo-seed.patch"), patch);
    git(dir, "apply", "--reverse", "--unidiff-zero", join(dir, ".kakapo-seed.patch"));
    rmSync(join(dir, ".kakapo-seed.patch"), { force: true });
  }
  return dir;
}

// The control. A case claims a reader can miss a defect in its diff; before believing that, the defect has
// to be on the screen. Every needle must be an added line of the diff the window will show.
export function control(dir, entry) {
  const diff = gitOk(dir, "diff", "HEAD") ?? "";
  const untracked = (gitOk(dir, "ls-files", "--others", "--exclude-standard") ?? "").trim().split("\n").filter(Boolean);
  const added = new Set();
  let shownAdded = 0;
  let shownRemoved = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) { added.add(line.slice(1).trim()); shownAdded += 1; }
    else if (line.startsWith("-") && !line.startsWith("---")) shownRemoved += 1;
  }
  for (const path of untracked) {
    let text = "";
    try { text = readFileSync(join(dir, path), "utf8"); } catch { continue; }
    const lines = text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    for (const line of lines) added.add(line.trim());
    shownAdded += lines.length;
  }
  const missing = entry.needles.filter((n) => !added.has(n.text.trim()));
  const files = new Set(untracked);
  for (const row of (gitOk(dir, "diff", "--name-only", "HEAD") ?? "").trim().split("\n")) if (row) files.add(row);
  return {
    ok: missing.length === 0 && added.size > 0,
    missing: missing.map((n) => `${n.file}: ${n.text.trim().slice(0, 70)}`),
    // The only reader of "how big is this case". The size git reports between two revisions is not it: a
    // file the change creates lands in the built repository untracked, which no `git diff` counts and the
    // window shows in full.
    shown: { files: files.size, added: shownAdded, removed: shownRemoved, lines: shownAdded + shownRemoved, newFiles: untracked.length },
  };
}

// The band the verb names: one agent change a reader is given half an hour for. Cases outside it stay in
// the corpus, because a 6-line diff and a 4,775-line diff are both real and both say something about a
// reading tool — they are simply not what a baseline is averaged over.
export function band(shown) {
  if (shown.lines < 80) return "small";
  if (shown.lines > 900) return "huge";
  return "agent";
}

function main() {
  const [command = "list"] = process.argv.slice(2);
  const asJson = process.argv.includes("--json");
  if (command === "derive") {
    const { cases, rejected } = derive();
    for (const entry of cases) {
      let dir = null;
      try {
        dir = build(entry);
        const checked = control(dir, entry);
        entry.shown = checked.shown;
        entry.band = band(checked.shown);
        entry.reproduces = checked.ok;
        if (!checked.ok) entry.controlFailure = checked.missing;
      } catch (error) {
        entry.reproduces = false;
        entry.controlFailure = [String(error.message).split("\n")[0]];
      } finally {
        if (dir) rmSync(dir, { recursive: true, force: true });
      }
    }
    for (const entry of cases.filter((c) => !c.reproduces)) {
      rejected.push({ pr: entry.pr, fix: entry.fix, why: `built, but the control failed: ${(entry.controlFailure ?? []).join(" | ")}` });
    }
    const kept = cases.filter((c) => c.reproduces);
    if (process.argv.includes("--write")) {
      writeFileSync(MANIFEST, `${JSON.stringify({ cases: kept, rejected }, null, 2)}\n`);
      console.log(`${kept.length} cases, ${rejected.length} rejected -> ${MANIFEST}`);
      return;
    }
    console.log(asJson ? JSON.stringify({ cases: kept, rejected }, null, 2) : `${kept.length} cases, ${rejected.length} rejected`);
    return;
  }
  if (command === "list") {
    const { cases, rejected } = manifest();
    if (asJson) { console.log(JSON.stringify({ cases, rejected }, null, 2)); return; }
    for (const entry of cases) {
      console.log(`${entry.id.padEnd(7)} ${entry.construction.padEnd(6)} ${entry.band.padEnd(5)} ${String(entry.shown.lines).padStart(5)} lines  ${String(entry.shown.files)} file(s)${entry.shown.newFiles ? ` (${entry.shown.newFiles} new)` : ""}  ${entry.title.slice(0, 64)}`);
    }
    const bands = {};
    for (const entry of cases) bands[entry.band] = (bands[entry.band] ?? 0) + 1;
    console.log(`\n${cases.length} cases, ${rejected.length} rejected — ${Object.entries(bands).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    return;
  }
  if (command === "build") {
    const id = process.argv[3];
    const entry = manifest().cases.find((c) => c.id === id);
    if (!entry) throw new Error(`no case ${id}`);
    const dir = build(entry, ROOT, { wide: process.argv.includes("--wide") });
    const checked = control(dir, entry);
    if (!checked.ok) console.error(`control failed: ${checked.missing.join(" | ") || "the diff is empty"}`);
    console.log(dir);
    return;
  }
  if (command === "check") {
    const { cases } = manifest();
    const only = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : null;
    const rows = [];
    for (const entry of cases) {
      if (only && entry.id !== only) continue;
      let dir = null;
      try {
        dir = build(entry);
        const checked = control(dir, entry);
        rows.push({ id: entry.id, construction: entry.construction, ...checked, size: checked.shown.lines });
      } catch (error) {
        rows.push({ id: entry.id, construction: entry.construction, ok: false, missing: [String(error.message).split("\n")[0]], size: entry.shown.lines });
      } finally {
        if (dir && !process.env.KAKAPO_SEED_KEEP) rmSync(dir, { recursive: true, force: true });
        else if (dir) console.error(`kept ${dir}`);
      }
    }
    if (asJson) { console.log(JSON.stringify(rows, null, 2)); return; }
    for (const row of rows) {
      const shown = row.shown ? `${row.shown.files} file(s), +${row.shown.added} -${row.shown.removed}` : "";
      console.log(`${row.ok ? "ok  " : "FAIL"} ${row.id.padEnd(7)} ${row.construction.padEnd(6)} ${String(row.size).padStart(5)} lines  ${shown}${row.ok ? "" : ` — ${row.missing.join(" | ")}`}`);
    }
    const bad = rows.filter((r) => !r.ok).length;
    console.log(`\n${rows.length - bad}/${rows.length} cases reproduce`);
    if (bad) process.exitCode = 1;
    return;
  }
  throw new Error(`unknown command ${command}`);
}

if (process.argv[1] && existsSync(process.argv[1]) && process.argv[1].endsWith("seed-corpus.mjs")) main();
