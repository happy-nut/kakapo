// What a reader gets through, and what they can answer, in the real window.
//
//   npm run review:bench                       the default sample of agent-band cases
//   npm run review:bench -- --all              every case the corpus holds
//   npm run review:bench -- --cases pr156,pr128
//   npm run review:bench -- --budget 150 --json
//
// This is not `review:smoke`. The smoke asks whether a feature still works; this asks what a reading
// policy costs a reader and what the window can answer, scored against `test/fixtures/seeded-defects.json`
// — where every case hides a defect a real review of this repository let through, and the fix commit's own
// message is the answer key.
//
// THE BUDGET. Published code-review rates are 200 to 400 lines an hour for defect-finding reading, so half
// an hour of a reader's attention is 100 to 200 changed lines. 150 is the middle of that and the number
// every miss rate below is a function of; `--budget` moves it. The consequence is worth stating plainly,
// because it is what this whole round is about: a 400-line change does not fit in 30 minutes, so the only
// question a reading tool can usefully answer is WHICH 150 lines, and a tool that answers it badly is not
// slow — it is wrong.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { ROOT as CORPUS_ROOT, build, manifest } from "./seed-corpus.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const harness = await import(join(ROOT, "scripts/lib/app-harness.mjs"));
const { PORT, checkoutElectronPids, launchApp, portHolder, preflightPort, readyPage, sleep, stopApp, until, waitForReviewReady } = harness;

function flag(name, fallback) {
  const at = process.argv.indexOf(name);
  if (at < 0) return fallback;
  return process.argv[at + 1];
}

const BUDGET = Number(flag("--budget", 150));
// The fourth fork this round has to decide is whether the agent explaining itself helps the reader. The
// honest material for that is the change's own author explaining it, which this history has: the commit
// message of the commit that introduced the defect. `--with-why` seeds it as the agent note kakapo already
// renders, anchored to the defect's own line, and every number below can then be read with and without it.
const WITH_WHY = process.argv.includes("--with-why");
// The corpus narrows a case to the files the fix came back to, which keeps it the size of one agent change
// and drops every changed test, every changed document and every rename from it. `--wide` shows the
// introducing commit's whole diff instead, which is the only condition in which this bench can measure
// what the reading order's exclusions cost.
const WIDE = process.argv.includes("--wide");
const asJson = process.argv.includes("--json");
const OUT = join(ROOT, "perf", "review-bench");

// The sample. Fixed rather than random, so two runs are comparable, and spread across the kinds of change
// the corpus holds: a new-file-only diff, a one-file rewrite, a wide multi-file change, an http defect, a
// missing-guard defect, and a viewer defect.
const SAMPLE = ["pr156", "pr128", "pr196", "pr174", "pr186", "pr124"];

function cases() {
  const all = manifest().cases;
  const named = flag("--cases", null);
  if (named) return named.split(",").map((id) => {
    const entry = all.find((row) => row.id === id.trim());
    if (!entry) throw new Error(`no case ${id}`);
    return entry;
  });
  if (process.argv.includes("--all")) return all.filter((entry) => entry.band === "agent");
  return SAMPLE.map((id) => all.find((row) => row.id === id)).filter(Boolean);
}

// Where the defect sits in the tree the reader is shown. The manifest holds the defect's text; the line is
// whatever line that text landed on in the built working copy, which is the number the window paints.
function needleLines(dir, entry) {
  const found = [];
  for (const needle of entry.needles) {
    let text;
    try { text = readFileSync(join(dir, needle.file), "utf8"); } catch { continue; }
    const lines = text.split("\n");
    const at = lines.findIndex((line) => line === needle.text);
    if (at >= 0) found.push({ file: needle.file, line: at + 1, text: needle.text });
  }
  return found;
}

async function session(repoDir, body) {
  const already = checkoutElectronPids();
  if (already.length) throw new Error(`a Kakapo from this checkout is already running (pid ${already.join(", ")}) — close it first`);
  if (!(await preflightPort(PORT))) throw new Error(`the debugger port ${PORT} is taken by: ${portHolder(PORT) || "something that will not say"}`);
  process.env.KAKAPO_DEV = "1";
  const started = performance.now();
  const { child, log } = launchApp(repoDir, []);
  try {
    const page = await readyPage(120000);
    if (!page) throw new Error(`the app never became ready\n${log().slice(-2000)}`);
    const toFunctions = performance.now() - started;
    await waitForReviewReady(page);
    const toFirstFile = performance.now() - started;
    const answer = await body(page, { toFunctions, toFirstFile });
    page.close();
    return answer;
  } finally {
    await stopApp(child);
    try {
      const { workspaceDataDirectory } = await import(join(ROOT, "dist/workspace-data.js"));
      const home = process.env.HOME || "";
      const dev = join(home, "Library", "Application Support", "Kakapo", "dev");
      rmSync(workspaceDataDirectory(dev, repoDir), { recursive: true, force: true });
    } catch { }
  }
}

const DUMP = `(async () => {
  const wrappers = Array.from(document.querySelectorAll('#diff2html-container .d2h-file-wrapper'));
  for (const wrapper of wrappers) { try { ensureFileReady(wrapper); } catch (e) { } }
  await new Promise((r) => setTimeout(r, 400));
  const files = wrappers.map((wrapper) => {
    const path = diffWrapperPathKey(wrapper);
    const pairs = diffSideRowPairs(wrapper);
    const rows = [];
    if (pairs) {
      const count = Math.max(pairs.oldRows.length, pairs.newRows.length);
      for (let i = 0; i < count; i++) {
        const newRow = pairs.newRows[i] || null;
        const oldRow = pairs.oldRows[i] || null;
        const cell = (row) => row ? row.querySelector('td:not(.d2h-code-side-linenumber):not(.d2h-code-linenumber)') : null;
        const newCell = cell(newRow); const oldCell = cell(oldRow);
        let mark = ' ';
        if ((newCell && newCell.classList.contains('d2h-change')) || (oldCell && oldCell.classList.contains('d2h-change'))) mark = '~';
        else if (newCell && newCell.classList.contains('d2h-ins')) mark = '+';
        else if (oldCell && oldCell.classList.contains('d2h-del')) mark = '-';
        const number = diffLineNumber(newRow) || diffLineNumber(oldRow);
        const text = (newRow ? diffLineText(newRow) : '') || (oldRow ? diffLineText(oldRow) : '');
        rows.push({ mark: mark, line: number, text: String(text).replace(/\\s+$/, '') });
      }
    }
    return { path: path, rows: rows };
  });
  return {
    compare: (document.querySelector('.compare-refs') || {}).textContent || '',
    changes: Array.from(document.querySelectorAll('#changes-panel .change-row, #changes-panel .file-link'))
      .map((row) => (row.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean),
    files: files,
  };
})()`;

const READING = `(async () => {
  openReadingOrder();
  const deadline = Date.now() + 90000;
  while (readingBusy && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
  const rows = visibleReadingRows('').map((row, index) => ({
    rank: index + 1, path: row.path, symbol: row.symbol, callers: row.callers, outside: row.outside,
    answered: row.answered, heuristic: row.heuristic, guard: row.guard, removed: row.removed,
    scanned: row.scanned, reason: readingReason(row),
  }));
  const scanned = readingScanned; const total = readingTotal;
  closeQuickOpen();
  return { rows: rows, scanned: scanned, total: total };
})()`;

// One policy run. The window is scrolled the way a reader scrolls it, a screen at a time, and stops the
// moment the budget of changed lines has passed in front of them. What is recorded is where the defect
// came into view, measured in lines of attention spent rather than in seconds — a reader's seconds are not
// this script's seconds, but the lines are the same lines.
// Put a hunk in front of the reader. A policy that jumps has to be able to jump, and the window's own
// scroll-to-a-line is what a reader's key would use.
async function visitLine(page, path, line) {
  // The diff lays out one file at a time, so putting a line in front of a reader means opening its file
  // first. `scrollIntoView` on a `df-inactive` wrapper scrolls nothing and was this bench's second wrong
  // number: every policy appeared to read five lines and stop.
  return page.evaluate(`(() => {
    const wrapper = diffWrapperByPath(${JSON.stringify(path)});
    if (!wrapper) return false;
    showOnlyFile(${JSON.stringify(path)}, true);
    const pairs = diffSideRowPairs(wrapper);
    if (!pairs) return false;
    const rows = pairs.newRows.concat(pairs.oldRows);
    const row = rows.find((candidate) => diffLineNumber(candidate) === ${Number(line)});
    (row || wrapper).scrollIntoView({ block: 'center' });
    return true;
  })()`);
}

async function seenSoFar(page, want) {
  const answer = await page.evaluate(`(() => {
    const report = attentionReport();
    if (!report) return null;
    const seen = {};
    report.files.forEach((file) => file.lines.forEach((line) => { seen[file.path + ':' + line] = true; }));
    return { total: report.totals.seenLines, seen: seen, hunks: report.hunks.map((hunk) => ({ path: hunk.path, firstLine: hunk.firstLine, seen: hunk.seen, lines: hunk.lines })) };
  })()`);
  if (!answer) return null;
  answer.needle = want.some((key) => answer.seen[key]);
  return answer;
}

// Two policies that are not an order over files at all. `unseen` is the key a reader would press to be
// taken to the next hunk nobody has looked at; `hunks` spends the budget one hunk per file in ⌘5's order
// instead of finishing each file. Both are prototypes of a fork this round has to decide, and both are
// measured here before any of them becomes a control on the screen.
async function jumpPolicy(page, order, needles, budget, mode) {
  await page.evaluate(`attentionStart({ dwellFloorMs: 0 })`);
  const want = needles.map((needle) => `${needle.file}:${needle.line}`);
  let needleAt = null;
  let steps = 0;
  const visited = new Set();
  for (let round = 0; round < 400; round += 1) {
    const state = await seenSoFar(page, want);
    if (!state) break;
    if (needleAt === null && state.needle) needleAt = state.total;
    if (state.total >= budget) break;
    let next = null;
    if (mode === "unseen") {
      next = state.hunks.find((hunk) => !hunk.seen && hunk.firstLine !== null && !visited.has(`${hunk.path}:${hunk.firstLine}`));
      if (!next) {
        // Nothing unseen among the hunks that have been laid out; open the next file in the given order,
        // so the question "what have I not seen" can reach a file that was never opened.
        const path = order.find((candidate) => !visited.has(candidate));
        if (!path) break;
        visited.add(path);
        await visitLine(page, path, 1);
        steps += 1;
        await sleep(130);
        continue;
      }
    } else {
      const byPath = new Map();
      for (const hunk of state.hunks) {
        if (hunk.seen || hunk.firstLine === null) continue;
        if (!byPath.has(hunk.path)) byPath.set(hunk.path, hunk);
      }
      for (const path of order) {
        if (byPath.has(path) && !visited.has(`${path}:${byPath.get(path).firstLine}`)) { next = byPath.get(path); break; }
      }
      if (!next) {
        const path = order.find((candidate) => !visited.has(candidate));
        if (!path) break;
        visited.add(path);
        await visitLine(page, path, 1);
        steps += 1;
        await sleep(130);
        continue;
      }
    }
    visited.add(`${next.path}:${next.firstLine}`);
    await visitLine(page, next.path, next.firstLine);
    steps += 1;
    await sleep(130);
  }
  const report = await page.evaluate(`attentionReport()`);
  await page.evaluate(`attentionStop()`);
  return {
    seenLines: report?.totals.seenLines ?? 0,
    changedLines: report?.totals.changedLines ?? 0,
    filesNeverShown: report?.totals.filesNeverShown ?? 0,
    passedHunks: report?.totals.passedHunks ?? 0,
    unreachedHunks: report?.totals.unreachedHunks ?? 0,
    hunks: report?.totals.hunks ?? 0,
    steps,
    // Seen means seen while the reader still had budget. A sighting at line 404 of a 150-line budget is a
    // miss, and recording it as a hit was this bench's first wrong number.
    needleSeen: needleAt !== null && needleAt <= budget,
    needleAtLines: needleAt,
    overshoot: Math.max(0, (report?.totals.seenLines ?? 0) - budget),
  };
}

// The reading order, spent a chunk at a time. The measurement that made this worth trying: where ⌘5 loses
// to the alphabet it is because its first file is large — 270 lines against 5 on pr196, 286 against 29 on
// pr126 — so the budget is gone before rank 2. A chunk keeps the continuity that reading one hunk at a time
// throws away, without letting rank 1 eat the half hour.
async function roundsPolicy(page, order, needles, budget, chunk) {
  await page.evaluate(`attentionStart({ dwellFloorMs: 0 })`);
  const want = needles.map((needle) => `${needle.file}:${needle.line}`);
  const at = new Map(order.map((path) => [path, 0]));
  let needleAt = null;
  let steps = 0;
  let done = false;
  while (!done) {
    done = true;
    for (const path of order) {
      const state = await seenSoFar(page, want);
      if (!state) { done = true; break; }
      if (needleAt === null && state.needle) needleAt = state.total;
      if (state.total >= budget) { done = true; break; }
      const from = at.get(path);
      if (from === null) continue;
      const placed = await page.evaluate(`(() => {
        const wrapper = diffWrapperByPath(${JSON.stringify(path)});
        if (!wrapper) return false;
        showOnlyFile(${JSON.stringify(path)}, true);
        const scroller = document.getElementById('diff2html-container');
        scroller.scrollTop = ${Number(0)} + ${JSON.stringify(path)}.length * 0;
        return true;
      })()`);
      if (!placed) { at.set(path, null); continue; }
      await page.evaluate(`(() => { document.getElementById('diff2html-container').scrollTop = ${from}; return true; })()`);
      let spent = 0;
      let moved = true;
      while (spent < chunk && moved) {
        steps += 1;
        await sleep(130);
        const inner = await seenSoFar(page, want);
        if (!inner) break;
        if (needleAt === null && inner.needle) needleAt = inner.total;
        if (inner.total >= budget) { done = true; break; }
        const next = await page.evaluate(`(() => {
          const scroller = document.getElementById('diff2html-container');
          const before = scroller.scrollTop;
          scroller.scrollTop = before + scroller.clientHeight * 0.8;
          return { moved: scroller.scrollTop > before, at: scroller.scrollTop };
        })()`);
        moved = next.moved;
        at.set(path, next.at);
        spent += 40;
      }
      if (!moved) at.set(path, null);
      else done = false;
      if (done) break;
    }
    if (order.every((path) => at.get(path) === null)) done = true;
  }
  const report = await page.evaluate(`attentionReport()`);
  await page.evaluate(`attentionStop()`);
  return {
    seenLines: report?.totals.seenLines ?? 0,
    changedLines: report?.totals.changedLines ?? 0,
    filesNeverShown: report?.totals.filesNeverShown ?? 0,
    passedHunks: report?.totals.passedHunks ?? 0,
    unreachedHunks: report?.totals.unreachedHunks ?? 0,
    hunks: report?.totals.hunks ?? 0,
    steps,
    needleSeen: needleAt !== null && needleAt <= budget,
    needleAtLines: needleAt,
    overshoot: Math.max(0, (report?.totals.seenLines ?? 0) - budget),
  };
}

async function policyRun(page, order, needles, budget) {
  await page.evaluate(`attentionStart({ dwellFloorMs: 0 })`);
  const want = needles.map((needle) => `${needle.file}:${needle.line}`);
  let needleAt = null;
  let steps = 0;
  for (const path of order) {
    const placed = await page.evaluate(`(() => {
      const wrapper = diffWrapperByPath(${JSON.stringify(path)});
      if (!wrapper) return false;
      showOnlyFile(${JSON.stringify(path)}, true);
      document.getElementById('diff2html-container').scrollTop = 0;
      return true;
    })()`);
    if (!placed) continue;
    for (let screen = 0; screen < 60; screen += 1) {
      steps += 1;
      await sleep(130);
      const seen = await page.evaluate(`(() => {
        const report = attentionReport();
        if (!report) return null;
        const seen = {};
        report.files.forEach((file) => file.lines.forEach((line) => { seen[file.path + ':' + line] = true; }));
        return { total: report.totals.seenLines, seen: seen };
      })()`);
      if (!seen) break;
      if (needleAt === null && want.some((key) => seen.seen[key])) needleAt = seen.total;
      if (seen.total >= budget) { steps = steps; break; }
      const more = await page.evaluate(`(() => {
        const scroller = document.getElementById('diff2html-container');
        const before = scroller.scrollTop;
        scroller.scrollTop = before + scroller.clientHeight * 0.8;
        return { moved: scroller.scrollTop > before };
      })()`);
      if (!more.moved) break;
    }
    const total = await page.evaluate(`(() => { const r = attentionReport(); return r ? r.totals.seenLines : 0; })()`);
    if (total >= budget) break;
  }
  const report = await page.evaluate(`attentionReport()`);
  await page.evaluate(`attentionStop()`);
  return {
    seenLines: report?.totals.seenLines ?? 0,
    changedLines: report?.totals.changedLines ?? 0,
    filesNeverShown: report?.totals.filesNeverShown ?? 0,
    passedHunks: report?.totals.passedHunks ?? 0,
    unreachedHunks: report?.totals.unreachedHunks ?? 0,
    hunks: report?.totals.hunks ?? 0,
    steps,
    needleSeen: needleAt !== null && needleAt <= budget,
    needleAtLines: needleAt,
    overshoot: Math.max(0, (report?.totals.seenLines ?? 0) - budget),
  };
}

// Is there any test in this tree that names this file? ⌘5 answers a narrower question — does a test THIS
// CHANGE touched name it — and the gap between the two answers is the point of asking.
function guardInTree(dir, path) {
  const tests = execFileSync("git", ["ls-files", "test"], { cwd: dir, encoding: "utf8" })
    .trim().split("\n").filter(Boolean);
  const normal = (name) => name.split("/").pop().replace(/\.[^.]+$/, "")
    .replace(/(?:[._-](?:test|spec|tests|specs))$/, "").replace(/^(?:test|spec)[._-]/, "");
  // `src/viewer/17-find-usages.js` is guarded by `test/find-usages.test.mjs`, and a stem read whole says
  // otherwise, because the slice's load-order prefix is part of its file name. The reading order's own
  // stem rule has the same blind spot; this ground truth must not share it, or the two agree by being
  // wrong together and the column reads 6 out of 6 correct while measuring nothing.
  const stems = new Set([normal(path), normal(path).replace(/^\d+-/, "")]);
  return tests.find((file) => stems.has(normal(file))) ?? "";
}

// Whether the language server's project even contains the file the defect is in. `tsconfig.json` here
// includes `src/**/*.ts` only, so every one of the 36,000 lines under `src/viewer/*.js` is outside it, and
// a caller question asked about them cannot come back with anything but zero.
function insideServerProject(dir, path) {
  let include = [];
  try { include = JSON.parse(readFileSync(join(dir, "tsconfig.json"), "utf8")).include ?? []; } catch { return null; }
  if (!include.length) return null;
  return include.some((pattern) => {
    // `**/` first, parked on a character no path holds, because turning it into `(?:.*/)?` leaves a `*`
    // behind that the next replacement then eats.
    const body = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\//g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0000/g, "(?:.*/)?");
    return new RegExp(`^${body}$`).test(path);
  });
}

function seedWhy(dir, entry, needles) {
  const message = execFileSync("git", ["log", "-1", "--format=%B", entry.intro], { cwd: dir, encoding: "utf8" }).trim();
  const anchor = needles[0];
  const body = message.split("\n\n").slice(0, 3).join("\n\n");
  const record = {
    id: 1, by: "agent", kind: "note", group: 1, role: "key",
    title: message.split("\n")[0].slice(0, 120),
    path: anchor.file, line: anchor.line, side: "new", anchor: anchor.text,
    text: body,
  };
  mkdirSync(join(dir, ".git", "kakapo"), { recursive: true });
  writeFileSync(join(dir, ".git", "kakapo", "comments.jsonl"), `${JSON.stringify(record)}\n`);
  return record;
}

async function runCase(entry) {
  const dir = build(entry, CORPUS_ROOT, { wide: WIDE });
  const needles = needleLines(dir, entry);
  const why = WITH_WHY && needles.length ? seedWhy(dir, entry, needles) : null;
  const out = join(OUT, `${entry.id}${WIDE ? "-wide" : ""}${WITH_WHY ? "-why" : ""}`);
  mkdirSync(out, { recursive: true });
  try {
    if (!needles.length) throw new Error("the defect text is not in the built tree, so nothing can be scored");
    const answer = await session(dir, async (page, timing) => {
      const dump = await page.evaluate(DUMP);
      const reading = await page.evaluate(READING);
      const readingMs = await (async () => {
        const started = performance.now();
        await page.evaluate(`(() => { resetReadingOrder(); return true; })()`);
        await page.evaluate(READING);
        return Math.round(performance.now() - started);
      })();

      const windowOrder = dump.files.map((file) => file.path);
      const readingOrder = reading.rows.map((row) => row.path);
      const alphaOrder = [...windowOrder].sort();
      // The control that decides what an alphabetical win means. If the alphabet is a reading principle,
      // reversing it should be about as bad as random; if it only wins because this repository happens to
      // keep its defects in files that sort early, the reverse is worse than random and the win is an
      // artifact of the path layout, not of the order.
      const reverseAlphaOrder = [...alphaOrder].reverse();
      const policies = {};
      for (const [name, order] of [["window", windowOrder], ["reading", readingOrder], ["alpha", alphaOrder], ["revalpha", reverseAlphaOrder]]) {
        policies[name] = await policyRun(page, order, needles, BUDGET);
      }
      policies.unseen = await jumpPolicy(page, readingOrder.length ? readingOrder : windowOrder, needles, BUDGET, "unseen");
      policies.hunks = await jumpPolicy(page, readingOrder.length ? readingOrder : windowOrder, needles, BUDGET, "hunks");
      policies.rounds = await roundsPolicy(page, readingOrder.length ? readingOrder : windowOrder, needles, BUDGET, 40);

      const needleFile = needles[0].file;
      const rank = readingOrder.indexOf(needleFile);
      const row = reading.rows.find((candidate) => candidate.path === needleFile);
      const treeGuard = guardInTree(dir, needleFile);
      return {
        timing: { toFunctionsMs: Math.round(timing.toFunctions), toFirstFileMs: Math.round(timing.toFirstFile), readingOrderMs: readingMs },
        dump,
        reading,
        policies,
        tasks: {
          // The reach signal's precondition, recorded beside the answer it decides.
          serverSeesNeedleFile: insideServerProject(dir, needleFile),
          // "Where should I start?" — answered in the tool, and scored by whether the defect's own file is
          // in the half of the ranking a reader gets to.
          whereToStart: {
            answered: readingOrder.length > 0,
            rank: rank < 0 ? null : rank + 1,
            of: readingOrder.length,
            inFirstHalf: rank >= 0 && rank < Math.ceil(readingOrder.length / 2),
            scanned: `${reading.scanned}/${reading.total}`,
          },
          // "Does this change reach outside itself?" — the tool answers with a number or with a dot, and a
          // dot is not an answer.
          reachOutside: {
            answered: !!row && row.answered,
            outside: row ? row.outside : null,
            heuristic: !!row && row.heuristic,
            symbol: row ? row.symbol : "",
          },
          // "Is this file guarded by a test?" — the tool answers about changed tests only.
          guarded: {
            answeredInTool: !!row,
            toolSays: row ? (row.guard || "") : "",
            treeHas: treeGuard,
            correct: !!row && Boolean(row.guard) === Boolean(treeGuard),
          },
        },
      };
    });
    writeFileSync(join(out, "result.json"), `${JSON.stringify({ case: entry, needles, why, ...answer }, null, 2)}\n`);
    writeFileSync(join(out, "screen.md"), screenTranscript(entry, answer, why));
    // The app's own answer, in the shape an offline ranking can be diffed against: anything that
    // reproduces ⌘5 without Electron is a second reader of a fact this window owns, and the only way to
    // know the two still agree is to write down what the window said.
    writeFileSync(join(ROOT, "perf", `reading-order-${entry.id}${WIDE ? "-wide" : ""}.json`),
      `${JSON.stringify({ case: entry.id, scanned: answer.reading.scanned, total: answer.reading.total, rows: answer.reading.rows }, null, 2)}\n`);
    return { id: entry.id, ok: true, ...answer };
  } catch (error) {
    writeFileSync(join(out, "error.txt"), String(error.stack ?? error));
    return { id: entry.id, ok: false, error: String(error.message ?? error).split("\n")[0] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// What the window put on the screen, written out so a reader who is not allowed the repository can be
// given exactly that and nothing else.
function screenTranscript(entry, answer, why) {
  const lines = [];
  lines.push(`# What kakapo shows for this change`);
  lines.push("");
  if (why) {
    lines.push(`## The agent's own note, on ${why.path}:${why.line}`);
    lines.push("");
    lines.push(`**${why.title}**`);
    lines.push("");
    lines.push(why.text);
    lines.push("");
  }
  lines.push(`Comparing: ${answer.dump.compare.replace(/\s+/g, " ").trim() || "(the window said nothing)"}`);
  lines.push("");
  lines.push(`## Changed files, as the window lists them`);
  lines.push("");
  for (const row of answer.dump.changes) lines.push(`- ${row}`);
  lines.push("");
  lines.push(`## Where the window says to start reading (⌘5)`);
  lines.push("");
  if (!answer.reading.rows.length) lines.push("(the panel ranked nothing)");
  for (const row of answer.reading.rows) {
    lines.push(`${String(row.rank).padStart(2)}. ${row.path}${row.symbol ? ` — ${row.symbol}` : ""}`);
    lines.push(`    ${row.reason}`);
  }
  lines.push("");
  lines.push(`## The diff, as the window paints it`);
  for (const file of answer.dump.files) {
    lines.push("");
    lines.push(`### ${file.path}`);
    lines.push("");
    lines.push("```");
    for (const row of file.rows) {
      if (row.mark === " " && !row.text) continue;
      lines.push(`${row.mark}${String(row.line ?? "").padStart(5)} ${row.text}`);
    }
    lines.push("```");
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

const rows = [];
for (const entry of cases()) {
  if (!asJson) process.stderr.write(`${entry.id} … `);
  const row = await runCase(entry);
  rows.push(row);
  if (!asJson) {
    process.stderr.write(row.ok
      ? `${row.policies.window.needleSeen ? "window sees" : "window misses"} / ${row.policies.reading.needleSeen ? "reading sees" : "reading misses"}\n`
      : `FAILED: ${row.error}\n`);
  }
}

mkdirSync(OUT, { recursive: true });
const good = rows.filter((row) => row.ok);
const missRate = (name) => good.length
  ? Math.round(100 * good.filter((row) => !row.policies[name].needleSeen).length / good.length)
  : null;
const POLICIES = ["window", "reading", "alpha", "revalpha", "unseen", "hunks", "rounds"];
const summary = {
  budget: BUDGET,
  withWhy: WITH_WHY,
  wide: WIDE,
  cases: rows.length,
  ran: good.length,
  missRate: Object.fromEntries(POLICIES.map((name) => [name, missRate(name)])),
  // Split out, because an order cannot be measured on a change that has one file in it: those cases are
  // the same walk five times over and they drag every policy towards the same number.
  multiFile: split(good.filter((row) => row.dump.files.length > 1)),
  singleFile: split(good.filter((row) => row.dump.files.length === 1)),
  medianToFirstFileMs: median(good.map((row) => row.timing.toFirstFileMs)),
  medianReadingOrderMs: median(good.map((row) => row.timing.readingOrderMs)),
  whereToStartAnswered: good.filter((row) => row.tasks.whereToStart.answered).length,
  reachOutsideAnswered: good.filter((row) => row.tasks.reachOutside.answered).length,
  guardedCorrect: good.filter((row) => row.tasks.guarded.correct).length,
  needleFileInServerProject: good.filter((row) => row.tasks.serverSeesNeedleFile === true).length,
  readingRowsWithNoReach: good.reduce((sum, row) => sum + row.reading.rows.filter((candidate) => !candidate.outside).length, 0),
  readingRows: good.reduce((sum, row) => sum + row.reading.rows.length, 0),
  perCase: rows.map((row) => row.ok ? {
    id: row.id,
    changedLines: row.policies.window.changedLines,
    needle: Object.fromEntries(POLICIES.map((name) => [name, row.policies[name].needleAtLines])),
    passedHunks: `${row.policies.window.passedHunks}/${row.policies.window.hunks}`,
    rank: `${row.tasks.whereToStart.rank ?? "-"}/${row.tasks.whereToStart.of}`,
    inProject: row.tasks.serverSeesNeedleFile,
    reach: row.tasks.reachOutside.answered ? row.tasks.reachOutside.outside : "·",
    guard: `${row.tasks.guarded.toolSays ? "yes" : "no"} vs tree ${row.tasks.guarded.treeHas ? "yes" : "no"}`,
    toFirstFileMs: row.timing.toFirstFileMs,
    readingOrderMs: row.timing.readingOrderMs,
  } : { id: row.id, error: row.error }),
};
writeFileSync(join(OUT, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);

function split(set) {
  return {
    cases: set.length,
    missRate: Object.fromEntries(POLICIES.map((name) => [
      name,
      set.length ? Math.round(100 * set.filter((row) => !row.policies[name].needleSeen).length / set.length) : null,
    ])),
  };
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.floor(sorted.length / 2)];
}

if (asJson) console.log(JSON.stringify(summary, null, 2));
else {
  console.log("");
  console.log(`budget ${BUDGET} changed lines of attention — the half hour a reader has`);
  console.log("");
  console.log(`case    changed ${POLICIES.map((name) => name.padStart(7)).join(" ")}  passed  rank    reach  lsp guard                 first file  ⌘5`);
  for (const row of summary.perCase) {
    if (row.error) { console.log(`${row.id.padEnd(7)} FAILED: ${row.error}`); continue; }
    const at = (value) => value === null ? "miss".padStart(7)
      : value > summary.budget ? `(${value})`.padStart(7)
        : `${value}`.padStart(7);
    console.log([
      row.id.padEnd(7), String(row.changedLines).padStart(7),
      ...POLICIES.map((name) => at(row.needle[name])),
      row.passedHunks.padStart(7),
      row.rank.padStart(7), String(row.reach).padStart(6), (row.inProject === null ? "?" : row.inProject ? "in" : "out").padStart(4), row.guard.padEnd(21),
      `${row.toFirstFileMs}ms`.padStart(10), `${row.readingOrderMs}ms`.padStart(7),
    ].join(" "));
  }
  console.log("");
  console.log(`miss rate over ${summary.ran} cases:      ${POLICIES.map((name) => `${name} ${summary.missRate[name]}%`).join("  ")}`);
  console.log(`      over the ${summary.multiFile.cases} multi-file cases: ${POLICIES.map((name) => `${name} ${summary.multiFile.missRate[name]}%`).join("  ")}`);
  console.log(`      over the ${summary.singleFile.cases} single-file cases: ${POLICIES.map((name) => `${name} ${summary.singleFile.missRate[name]}%`).join("  ")}   (no order can differ here)`);
  console.log(`a number in brackets is a sighting after the budget was spent, which is a miss`);
  console.log(`answered in the tool: where to start ${summary.whereToStartAnswered}/${summary.ran}, reach outside ${summary.reachOutsideAnswered}/${summary.ran}, guard matches the tree ${summary.guardedCorrect}/${summary.ran}`);
  console.log(`⌘5 rows ranked with no reach at all: ${summary.readingRowsWithNoReach}/${summary.readingRows} — those are ordered by the tie-breakers only`);
  console.log(`defect's file inside the language server's project: ${summary.needleFileInServerProject}/${summary.ran}`);
  console.log(`median time to the first file ${summary.medianToFirstFileMs}ms, to a ⌘5 ranking ${summary.medianReadingOrderMs}ms`);
  console.log(`transcripts and per-case numbers in ${OUT}`);
}
if (!good.length) process.exitCode = 1;
