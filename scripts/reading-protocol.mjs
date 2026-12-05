// Is kakapo's ⌘5 a good reading protocol? Scored the way a reading study is scored: against cases whose
// findings are known, as a miss rate.
//
//   node scripts/reading-protocol.mjs regions       the protocol's regions, and what detects each one
//   node scripts/reading-protocol.mjs measure       [--band agent] [--only pr6,pr23] [--wide true]
//                                                   [--lanes 3] [--wait 180000]
//   node scripts/reading-protocol.mjs report        [--budget 400] [--band agent] [--wide true]
//   node scripts/reading-protocol.mjs satisfaction  [--only pr187] [--n 5]
//
// KAKAPO_PROTOCOL_HEAP sets the per-case child's heap in MB (default 4096); a wide case needs 12288. Run
// `satisfaction` one case per process — twenty in one reached the heap limit and produced no table at all.
//
// `measure` builds every case of test/fixtures/seeded-defects.json, opens the real review page for it in
// jsdom, presses ⌘5, and writes perf/reading-protocol.json. `report` prints the table from that file and
// imports nothing heavy, so the table can be re-read without a run.
//
// WHAT IS NOT RESTATED HERE. AGENTS.md's rule is that a fact the viewer asks about has exactly one reader.
// Every fact this script scores ⌘5 on is read out of the viewer itself, in a window that has loaded
// dist/viewer.client.js: the row order comes from visibleReadingRows(''), which sorts by the real
// readingRowWeight; row.outside, row.guard and row.removed are the viewer's own fields; projectScopeOf and
// documentPath are called on the window. The ranking is never recomputed here.
//
// WHAT IS RESTATED, DELIBERATELY, IN ONE PLACE. Two things:
//   1. The IPC bridge. In the app, queryProjectAnalysis reaches the main process over window.kakapoAnalysis;
//      here `bridge` below hands the same request object to ProjectAnalysis.query in-process. That is the
//      Electron boundary and nothing about the ranking.
//   2. Two region detectors, detectValueFlips and detectInteriorHunks, which no file in src/ owns. They are
//      declared in test/fixtures/reading-protocol.json and test/reading-protocol.test.mjs fails by name if
//      the two disagree.
//
// WHAT ANSWERS "callers". Two runs per case. `lsp` lets ProjectAnalysis resolve the bundled
// typescript-language-server, which is the steady state a reviewer sits in. `index` forces the heuristic
// engine by resolving no server, which is what the panel shows while a server is still cold and for every
// language that has none. They rank differently often enough that reporting one would be reporting a guess.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exitAfterFlush } from "./lib/exit.mjs";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const PROTOCOL = join(ROOT, "test", "fixtures", "reading-protocol.json");
export const NUMBERS = join(ROOT, "perf", "reading-protocol.json");
// The wide corpus is a different question, not a better answer to the same one, so it gets its own file:
// narrow is one agent change, wide is the whole introducing commit including the tests and documents ⌘5
// refuses to list. Mixing them would average two populations.
export const WIDE_NUMBERS = join(ROOT, "perf", "reading-protocol-wide.json");

// AGENTS.md: a rebuild during a run invalidates the run, silently. Three agents share this checkout, and one
// of them rebuilt dist/ nineteen seconds before a 50-minute measurement finished — the last cases were
// measured against different code from the first. Every run records what it ran against and says so if that
// moved underneath it.
const BUILD_FILES = ["analysis.js", "lsp.js", "analysis-index.js", "diff.js", "build.js", "viewer.client.js"];
export function buildSignature() {
  const hash = createHash("sha256");
  for (const file of BUILD_FILES) {
    const at = join(ROOT, "dist", file);
    hash.update(file).update(existsSync(at) ? readFileSync(at) : Buffer.from("missing"));
  }
  return hash.digest("hex").slice(0, 16);
}

export function protocol() {
  return JSON.parse(readFileSync(PROTOCOL, "utf8"));
}

// ---------------------------------------------------------------------------------------------------
// The two detectors nothing in src/ owns.
// ---------------------------------------------------------------------------------------------------

// Everything a literal can be, replaced by one placeholder. A line that is the same afterwards and
// different before changed only a value.
const LITERAL = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b(?:true|false|null|undefined)\b|\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;
const skeleton = (text) => text.replace(LITERAL, "\u0000");

export function detectValueFlips(file) {
  let flips = 0;
  for (const hunk of file.hunks || []) {
    const added = hunk.lines.filter((line) => line.kind === "add");
    const deleted = hunk.lines.filter((line) => line.kind === "delete");
    const taken = new Set();
    for (const gone of deleted) {
      const key = skeleton(gone.text.trim());
      if (!/\u0000/.test(key)) continue;
      const at = added.findIndex((line, index) =>
        !taken.has(index) && skeleton(line.text.trim()) === key && line.text.trim() !== gone.text.trim());
      if (at >= 0) { taken.add(at); flips += 1; }
    }
  }
  return flips;
}

// git's own funcname context, which src/diff.ts parses into DiffHunk.title. A hunk that has one and does not
// change the line it names is a hunk inside a declaration this change left alone.
export function detectInteriorHunks(file) {
  let interior = 0;
  for (const hunk of file.hunks || []) {
    const title = String(hunk.title || "").trim();
    if (!title) continue;
    const touchesHead = hunk.lines.some((line) =>
      line.kind !== "context" && line.text.trim() === title);
    if (!touchesHead) interior += 1;
  }
  return interior;
}

// ---------------------------------------------------------------------------------------------------
// The regions, in the protocol's order. Each takes the facts for one file.
// ---------------------------------------------------------------------------------------------------

export const REGION_DETECTORS = [
  ["escaping-declaration", (f) => f.outside > 0],
  ["removal-without-replacement", (f) => f.removed > 0],
  ["changed-default", (f) => f.valueFlips > 0],
  ["interior-hunk", (f) => f.interiorHunks > 0],
  ["new-file", (f) => f.status === "added"],
  ["renamed-file", (f) => f.status === "renamed"],
  ["changed-test", (f) => f.scope === "test"],
  ["changed-prose", (f) => f.prose === true],
  ["unclassified", () => true],
];

export function classifyFile(facts) {
  const regions = [];
  for (const [id, detect] of REGION_DETECTORS) {
    if (id === "unclassified") continue;
    if (detect(facts)) regions.push(id);
  }
  return regions.length ? regions : ["unclassified"];
}

export function leadingRegion(facts) {
  const regions = classifyFile(facts);
  for (const [id] of REGION_DETECTORS) if (regions.includes(id)) return id;
  return "unclassified";
}

const REGION_ORDER = new Map(REGION_DETECTORS.map(([id], index) => [id, index]));

// ---------------------------------------------------------------------------------------------------
// Policies. Each takes the case's facts and returns the paths in the order a reader would meet them. A path
// a policy leaves out is one the reader never sees and never spends a line on.
// ---------------------------------------------------------------------------------------------------

export function policies(kase) {
  const facts = kase.files;
  const paths = facts.map((f) => f.path);
  const byPath = new Map(facts.map((f) => [f.path, f]));
  const needlePaths = new Set(kase.needles.map((n) => n.path));
  const bySize = (a, b) => byPath.get(a).shown - byPath.get(b).shown || a.localeCompare(b);
  const byRegion = (dir) => (a, b) =>
    REGION_ORDER.get(leadingRegion(byPath.get(a))) - REGION_ORDER.get(leadingRegion(byPath.get(b)))
    || dir * (byPath.get(a).shown - byPath.get(b).shown)
    || a.localeCompare(b);
  return {
    "kakapo5 (lsp)": kase.reading.lsp.order,
    "kakapo5 (index)": kase.reading.index.order,
    git: paths.slice(),
    alphabetical: paths.slice().sort((a, b) => a.localeCompare(b)),
    "largest-hunk-first": paths.slice().sort((a, b) =>
      byPath.get(b).largestHunk - byPath.get(a).largestHunk || a.localeCompare(b)),
    protocol: paths.slice().sort(byRegion(1)),
    "protocol (largest first)": paths.slice().sort(byRegion(-1)),
    "alphabetical (reversed)": paths.slice().sort((a, b) => b.localeCompare(a)),
    // ⌘5's own weight, divided by what the row costs to read. Same signal, paid for.
    "kakapo5 / lines (lsp)": kase.reading.lsp.order.slice().sort((a, b) =>
      (weightPerLine(kase, "lsp", b) - weightPerLine(kase, "lsp", a)) || a.localeCompare(b)),
    "smallest-file-first": paths.slice().sort(bySize),
    "floor (needle file first)": [...paths].sort((a, b) =>
      Number(needlePaths.has(b)) - Number(needlePaths.has(a)) || bySize(a, b)),
    "ceiling (needle file last)": [...paths].sort((a, b) =>
      Number(needlePaths.has(a)) - Number(needlePaths.has(b)) || bySize(a, b)),
  };
}

function weightPerLine(kase, engine, path) {
  const row = kase.reading[engine].rows.find((entry) => entry.path === path);
  const file = kase.files.find((entry) => entry.path === path);
  if (!row || !file) return 0;
  return row.weight / Math.max(1, file.shown);
}

export const RANDOM_POLICY = "random order (200 shuffles)";

export const POLICY_NAMES = [
  "kakapo5 (lsp)", "kakapo5 (index)", "git", "alphabetical", "alphabetical (reversed)",
  "kakapo5 / lines (lsp)", "largest-hunk-first", "smallest-file-first", "protocol",
  "protocol (largest first)", RANDOM_POLICY,
  "floor (needle file first)", "ceiling (needle file last)",
];

// The null an ordering has to beat. Alphabetical is not it: this repository's most defect-prone file is
// called src/app-main.ts, which sorts near the top of src/, so "sort by name" carries an accident of naming
// that is nothing to do with reading. An order drawn at random carries no such accident, so the question
// "does ⌘5's ranking know anything about where defects are" is ⌘5 against this row and not against the
// alphabet. Seeded, so the row is the same number every run.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomCosts(kase, shuffles = 200, seed = 20261205) {
  const random = mulberry32(seed + kase.id.length);
  const paths = kase.files.map((file) => file.path);
  const costs = [];
  for (let round = 0; round < shuffles; round += 1) {
    const order = paths.slice();
    for (let at = order.length - 1; at > 0; at -= 1) {
      const pick = Math.floor(random() * (at + 1));
      [order[at], order[pick]] = [order[pick], order[at]];
    }
    costs.push(Math.min(...costToNeedles(order, kase)));
  }
  return costs;
}

// What a policy costs to get to a needle: every shown line of every file ordered before it, plus the
// needle's own offset inside its file. Infinity when the policy never lists the needle's file at all.
export function costToNeedles(order, kase) {
  const byPath = new Map(kase.files.map((f) => [f.path, f]));
  const costs = kase.needles.map(() => Infinity);
  let cumulative = 0;
  for (const path of order) {
    const file = byPath.get(path);
    if (!file) continue;
    kase.needles.forEach((needle, index) => {
      if (needle.path !== path) return;
      costs[index] = Math.min(costs[index], cumulative + needle.offset);
    });
    cumulative += file.shown;
  }
  return costs;
}

export function scoreCase(kase, budget) {
  const out = {};
  for (const [name, order] of Object.entries(policies(kase))) {
    const costs = costToNeedles(order, kase);
    const first = Math.min(...costs);
    out[name] = {
      firstCost: Number.isFinite(first) ? first : null,
      hit: first <= budget,
      needlesHit: costs.filter((cost) => cost <= budget).length,
      needles: costs.length,
    };
  }
  const shuffled = randomCosts(kase).sort((a, b) => a - b);
  const reached = shuffled.filter((cost) => cost <= budget).length;
  out[RANDOM_POLICY] = {
    firstCost: shuffled[Math.floor(shuffled.length / 2)],
    hit: reached / shuffled.length >= 0.5,
    hitShare: reached / shuffled.length,
    needlesHit: 0,
    needles: 0,
  };
  return out;
}

export function scoreAll(cases, budget) {
  const rows = POLICY_NAMES.map((name) => {
    let missed = 0;
    let needlesHit = 0;
    let needles = 0;
    const costs = [];
    for (const kase of cases) {
      const scored = scoreCase(kase, budget)[name];
      // The random row is a distribution, not an order: its miss is the share of shuffles that did not
      // reach the needle, summed as an expectation rather than counted as a yes or a no.
      missed += name === RANDOM_POLICY ? 1 - scored.hitShare : (scored.hit ? 0 : 1);
      needlesHit += scored.needlesHit;
      needles += scored.needles;
      costs.push(scored.firstCost ?? Infinity);
    }
    const finite = costs.filter(Number.isFinite).sort((a, b) => a - b);
    return {
      policy: name,
      cases: cases.length,
      missed,
      missRate: cases.length ? missed / cases.length : 0,
      needlesHit,
      needles,
      needleMissRate: needles ? 1 - needlesHit / needles : 0,
      medianCost: finite.length ? finite[Math.floor(finite.length / 2)] : null,
      neverListed: costs.filter((cost) => !Number.isFinite(cost)).length,
    };
  });
  return rows;
}

// ---------------------------------------------------------------------------------------------------
// The run.
// ---------------------------------------------------------------------------------------------------

// A wide diff over shouldLazyRender's threshold (60 files or 4,000 hunk lines) used to throw at load:
// 01-core.js called setupLazyDiff() at top level, the chain reached paintDiffSemanticTokens, and that read
// `sourceByPath` before its own `let` 289 lines further down the same slice. This harness carried
// `lazy: false` to route around it. The bundle now defers both halves of that boot past the dead zone, so
// the lazy path is measured as the app runs it and the workaround is gone.
const DIFF_OPTIONS = { base: "HEAD", staged: false, includeUntracked: true, context: 12 };

async function measureOne(entry, deps, options = {}) {
  const { loadViewer, ProjectAnalysis, buildDiffReview, readUnifiedDiff, parseUnifiedDiff, seed } = deps;
  const dir = seed.build(entry, ROOT, options.wide ? { wide: true } : {});
  const note = [];
  try {
    if (options.nodeModules && !existsSync(join(dir, "node_modules"))) {
      // The repository's own .gitignore says `node_modules/`, a directory-only pattern, and a symlink is a
      // file to git. Without this line the link itself arrives as an untracked new file in the diff, which
      // is the harness putting a row on the screen and then scoring the reader for not reading it.
      writeFileSync(join(dir, ".git", "info", "exclude"), "node_modules\n", { flag: "a" });
      try { symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules")); } catch { note.push("no node_modules link"); }
    }
    const diffText = readUnifiedDiff({ ...DIFF_OPTIONS, root: dir });
    const diffFiles = parseUnifiedDiff(diffText);
    const build = buildDiffReview({ ...DIFF_OPTIONS, root: dir, title: entry.id, lazyLoad: false, app: true });
    // The control on reading the diff twice: the page was built from the same text this script scored.
    if (build.files !== diffFiles.length) note.push(`diff disagreement: page ${build.files} files, scorer ${diffFiles.length}`);

    const perFile = new Map();
    for (const file of diffFiles) {
      const shown = file.hunks.reduce((sum, hunk) =>
        sum + hunk.lines.filter((line) => line.kind !== "context").length, 0);
      const largestHunk = file.hunks.reduce((max, hunk) =>
        Math.max(max, hunk.lines.filter((line) => line.kind !== "context").length), 0);
      perFile.set(file.displayPath, {
        path: file.displayPath,
        status: file.status,
        shown,
        largestHunk,
        hunks: file.hunks.length,
        valueFlips: detectValueFlips(file),
        interiorHunks: detectInteriorHunks(file),
        outside: 0,
        callers: 0,
        answered: false,
        guard: "",
        removed: 0,
        scope: "production",
        prose: false,
      });
    }

    const needles = locateNeedles(diffFiles, entry.needles);
    for (const needle of needles) if (!needle.path) note.push(`needle not on screen: ${needle.text.slice(0, 40)}`);

    const reading = {};
    let facts = null;
    for (const engine of ["lsp", "index"]) {
      const analysis = new ProjectAnalysis(dir, engine === "lsp" ? {} : { resolveServer: () => undefined });
      let calls = 0;
      const bridge = async (request) => { calls += 1; return await analysis.query(request); };
      const viewer = await loadViewer(build.html, { analysisBridge: bridge });
      try {
        const started = Date.now();
        viewer.document.dispatchEvent(new viewer.window.KeyboardEvent("keydown",
          { bubbles: true, code: "Digit5", key: "5", metaKey: true }));
        await viewer.settle(20);
        const deadline = Date.now() + (options.waitMs ?? 180_000);
        while (viewer.window.readingBusy && Date.now() < deadline) await viewer.settle(100);
        await viewer.settle(50);
        const busy = Boolean(viewer.window.readingBusy);
        if (busy) note.push(`${engine}: still scanning when the wait ran out`);
        const rows = viewer.window.visibleReadingRows("").map((row) => ({
          path: row.path,
          symbol: row.symbol || "",
          outside: row.outside,
          callers: row.callers,
          answered: !!row.answered,
          guard: row.guard || "",
          removed: row.removed,
          scanned: !!row.scanned,
          // Which engine answered the row's winning symbol. Left out of the first runs, which is why a
          // before-and-after about the call-hierarchy fallthrough could not be checked against them.
          heuristic: !!row.heuristic,
          weight: viewer.window.readingRowWeight(row),
        }));
        // The rendered list is what a reader sees; visibleReadingRows is where it comes from. If they ever
        // disagree the number below is scoring something nobody is shown.
        const painted = viewer.$all("#quick-open-results .reading-result")
          .map((node) => node.getAttribute("title").replace(/:\d+$/, ""));
        if (painted.join("\n") !== rows.map((row) => row.path).join("\n")) {
          note.push(`${engine}: painted order differs from visibleReadingRows`);
        }
        reading[engine] = { order: rows.map((row) => row.path), rows, calls, ms: Date.now() - started, busy };
        if (!facts) {
          const paths = viewer.window.readingChangedPaths();
          const tests = viewer.window.readingChangedTestPaths();
          facts = paths.map((path) => ({
            path,
            scope: viewer.window.projectScopeOf(path),
            prose: !!viewer.window.documentPath(path),
            removed: viewer.window.readingRemovedWithoutReplacement(path),
            guard: viewer.window.readingGuardedBy(path, tests),
          }));
        }
      } finally {
        try { analysis.dispose(); } catch { }
        try { viewer.window.close(); } catch { }
      }
    }

    for (const row of facts ?? []) {
      const file = perFile.get(row.path);
      if (!file) continue;
      file.scope = row.scope;
      file.prose = row.prose;
      file.removed = row.removed;
      file.guard = row.guard;
    }
    // row.outside is the viewer's, and the lsp run is the steady state, so that is the one the regions read.
    for (const row of reading.lsp.rows) {
      const file = perFile.get(row.path);
      if (!file) continue;
      file.outside = row.outside;
      file.callers = row.callers;
      file.answered = row.answered;
    }
    for (const file of perFile.values()) file.regions = classifyFile(file);

    return {
      id: entry.id,
      pr: entry.pr,
      band: entry.band,
      construction: entry.construction,
      defect: entry.defect,
      title: entry.title,
      shown: entry.shown,
      files: [...perFile.values()],
      needles: needles.filter((needle) => needle.path),
      droppedByReadingOrder: [...perFile.keys()].filter((path) => !reading.lsp.order.includes(path)),
      reading,
      note,
    };
  } finally {
    if (!process.env.KAKAPO_PROTOCOL_KEEP) rmSync(dir, { recursive: true, force: true });
    else console.error(`kept ${dir}`);
  }
}

// Where each needle sits in the diff, in shown lines from the top of its own file. The manifest names the
// file the fix touched; the needle is looked for there first and anywhere else second, because a rename
// between intro and fix would otherwise read as "the defect is not on screen".
export function locateNeedles(diffFiles, needles) {
  const offsets = new Map();
  for (const file of diffFiles) {
    let shown = 0;
    const seen = new Map();
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (line.kind === "context") continue;
        shown += 1;
        const text = line.text.trim();
        if (line.kind === "add" && text && !seen.has(text)) seen.set(text, shown);
      }
    }
    offsets.set(file.displayPath, { seen, shown });
  }
  return needles.map((needle) => {
    const text = needle.text.trim();
    const own = offsets.get(needle.file);
    if (own?.seen.has(text)) return { path: needle.file, offset: own.seen.get(text), text, statedFile: needle.file };
    for (const [path, entry] of offsets) {
      if (entry.seen.has(text)) return { path, offset: entry.seen.get(text), text, statedFile: needle.file };
    }
    return { path: "", offset: Infinity, text, statedFile: needle.file };
  });
}

async function loadDeps() {
  return {
    seed: await import(join(ROOT, "scripts", "seed-corpus.mjs")),
    loadViewer: (await import(join(ROOT, "test", "helpers", "dom.mjs"))).loadViewer,
    ProjectAnalysis: (await import(join(ROOT, "dist", "analysis.js"))).ProjectAnalysis,
    buildDiffReview: (await import(join(ROOT, "dist", "build.js"))).buildDiffReview,
    readUnifiedDiff: (await import(join(ROOT, "dist", "diff.js"))).readUnifiedDiff,
    parseUnifiedDiff: (await import(join(ROOT, "dist", "diff.js"))).parseUnifiedDiff,
  };
}

const CASE_MARKER = "\u0000reading-protocol-case\u0000";

// One case per process. jsdom holds on to a window after close(), and a page built from a real repository
// is megabytes of DOM: thirteen of them in one process reached the heap limit and took the run with them.
// A child also bounds a case that hangs, which the in-process loop could not.
async function measureInChild(entry, waitMs, wide) {
  const { spawn } = await import("node:child_process");
  return new Promise((done) => {
    const child = spawn(process.execPath, [
      `--max-old-space-size=${process.env.KAKAPO_PROTOCOL_HEAP ?? 4096}`,
      join(ROOT, "scripts", "reading-protocol.mjs"),
      "measure-one", "--id", entry.id, "--wait", String(waitMs), ...(wide ? ["--wide", "true"] : []),
    ], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const killer = setTimeout(() => child.kill("SIGKILL"), waitMs * 2 + 120_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.once("close", (code) => {
      clearTimeout(killer);
      const at = out.indexOf(CASE_MARKER);
      if (at < 0) {
        done({ ok: false, why: (err.trim().split("\n").pop() || `exit ${code}`).slice(0, 160) });
        return;
      }
      try { done({ ok: true, measured: JSON.parse(out.slice(at + CASE_MARKER.length)) }); }
      catch (error) { done({ ok: false, why: `unreadable child output: ${error.message}` }); }
    });
  });
}

async function measureOneCommand(argv) {
  const deps = await loadDeps();
  const entry = deps.seed.manifest().cases.find((row) => row.id === argv.id);
  if (!entry) throw new Error(`no case ${argv.id}`);
  const started = Date.now();
  const measured = await measureOne(entry, deps, {
    nodeModules: true, waitMs: Number(argv.wait ?? 180_000), wide: argv.wide === "true",
  });
  measured.ms = Date.now() - started;
  // A case's JSON is far over a pipe's 64KB buffer, so this write is asynchronous and process.exit() below
  // would drop its tail. One wide case came back as "unterminated string at position 65513" and read like
  // the app failing; it was this. Wait for the drain before anyone exits.
  await new Promise((done) => process.stdout.write(CASE_MARKER + JSON.stringify(measured), done));
}

async function measure(argv) {
  const band = argv.band ?? null;
  const only = argv.only ? new Set(argv.only.split(",")) : null;
  const seed = await import(join(ROOT, "scripts", "seed-corpus.mjs"));
  const waitMs = Number(argv.wait ?? 180_000);
  const wide = argv.wide === "true";
  const target = wide ? WIDE_NUMBERS : NUMBERS;
  const wanted = seed.manifest().cases
    .filter((entry) => !band || entry.band === band)
    .filter((entry) => !only || only.has(entry.id));
  const spec = protocol();
  const build = buildSignature();
  // A run of one case used to rewrite the whole file, which threw away fifty-two cases that had just taken
  // an hour. Cases measured against this same dist are kept and replaced by id; a different dist starts over,
  // because half a file from each of two builds is not a measurement of either.
  const previous = existsSync(target) ? JSON.parse(readFileSync(target, "utf8")) : null;
  const keep = previous && previous.build === build ? previous : null;
  const attempted = new Set(wanted.map((entry) => entry.id));
  const cases = (keep?.cases ?? []).filter((kase) => !attempted.has(kase.id));
  const failed = (keep?.failed ?? []).filter((row) => !attempted.has(row.id));
  if (keep) console.error(`keeping ${cases.length} case(s) already measured against dist ${build}`);
  mkdirSync(dirname(target), { recursive: true });
  // Written after every case, not at the end: one case that hangs or throws otherwise costs the whole run.
  const flush = () => writeFileSync(target, `${JSON.stringify({
    ...(keep?.satisfaction ? { satisfaction: keep.satisfaction } : {}),
    measuredAt: new Date().toISOString(),
    wide,
    build,
    budget: spec.budget,
    engines: {
      lsp: "ProjectAnalysis with the bundled typescript-language-server — the steady state",
      index: "ProjectAnalysis with resolveServer: () => undefined — the heuristic engine the panel shows cold",
    },
    cases,
    failed,
  }, null, 2)}\n`);
  const lanes = Math.max(1, Number(argv.lanes ?? 3));
  const queue = [...wanted];
  const runLane = async () => {
    while (queue.length) {
      const entry = queue.shift();
      const result = await measureInChild(entry, waitMs, wide);
      if (result.ok) {
        const measured = result.measured;
        cases.push(measured);
        console.error(`ok   ${entry.id.padEnd(7)} ${String(measured.ms).padStart(6)}ms  ${measured.files.length} file(s)`
          + `  ⌘5 rows lsp=${measured.reading.lsp.order.length} index=${measured.reading.index.order.length}`
          + `${measured.note.length ? `  — ${measured.note.join("; ")}` : ""}`);
      } else {
        failed.push({ id: entry.id, why: result.why });
        console.error(`FAIL ${entry.id.padEnd(7)} ${result.why}`);
      }
      flush();
    }
  };
  await Promise.all(Array.from({ length: lanes }, runLane));
  const order = seed.manifest().cases.map((row) => row.id);
  cases.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  flush();
  const after = buildSignature();
  if (after !== build) {
    console.error(`\nINVALID: dist/ changed under this run (${build} -> ${after}). Rebuild, then measure again.`);
    process.exitCode = 1;
  }
  console.error(`\n${cases.length} measured, ${failed.length} failed, dist ${build} -> ${target}`);
}

// ---------------------------------------------------------------------------------------------------
// Satisfaction of search: does finding one thing make the next thing in the same file less likely to be
// seen? kakapo's mechanism is the viewed mark. setFileViewed(path, true) puts .file-viewed on the wrapper,
// whose body is display:none, and nextUnviewedTarget steps F7 over every hunk the file has left.
//
// Measured as a presence before an absence. The same window, the same key, pressed the same number of
// times: first with no mark, which must reach both hunks, then with the mark, which must reach neither.
// An absence on its own would be a probe that forgot to press the key.
// ---------------------------------------------------------------------------------------------------

const SATISFACTION_KEY = { code: "F7", key: "F7" };

// F7 steps by change block inside the file it is in and only crosses to another hunk when that file has no
// block left, so the location hash stands still for most presses. hunkIndexAtCaret() is the viewer's own
// answer to "which hunk is the caret in", and that is the stop. Reading a class name instead reported one
// stop for a ten-hunk file and would have made the whole measurement a probe bug.
async function stepThroughChanges(viewer, presses) {
  const stops = [];
  for (let at = 0; at < presses; at += 1) {
    viewer.document.dispatchEvent(new viewer.window.KeyboardEvent("keydown",
      { bubbles: true, cancelable: true, ...SATISFACTION_KEY }));
    await viewer.settle(25);
    const index = viewer.window.hunkIndexAtCaret();
    if (!Number.isFinite(index) || index < 0) { stops.push({ path: "", hunk: -1 }); continue; }
    stops.push({ path: viewer.window.hunkPathAt(index), hunk: index });
  }
  return stops;
}

async function satisfaction(argv) {
  const data = numbers();
  const build = buildSignature();
  if (data.build && data.build !== build) {
    console.error(`note: perf/reading-protocol.json was measured against dist ${data.build}, this run is ${build}`);
  }
  const seed = await import(join(ROOT, "scripts", "seed-corpus.mjs"));
  const { loadViewer } = await import(join(ROOT, "test", "helpers", "dom.mjs"));
  const { buildDiffReview } = await import(join(ROOT, "dist", "build.js"));
  const { readUnifiedDiff, parseUnifiedDiff } = await import(join(ROOT, "dist", "diff.js"));

  // The effect needs a file that still has something left in it after the finding. A file with one hunk has
  // nothing left to lose; a file with several loses all of them to one mark.
  const band = data.cases.filter((entry) => entry.band === "agent");
  const exposed = [];
  for (const kase of band) {
    for (const path of new Set(kase.needles.map((needle) => needle.path))) {
      const file = kase.files.find((row) => row.path === path);
      if (!file || file.hunks < 2) continue;
      exposed.push({ id: kase.id, path, hunks: file.hunks });
    }
  }
  const atRisk = exposed.reduce((sum, entry) => sum + entry.hunks - 1, 0);
  console.log(`${exposed.length} of ${band.length} agent-band cases put a finding in a file that has more `
    + `than one hunk. ${atRisk} hunks sit behind a finding in those files: that is what one viewed mark `
    + "takes off the screen and out of F7.\n");

  // One process per case when driven from a loop: twenty cases of two jsdom windows each reached the heap
  // limit nineteen minutes in and produced no table at all.
  const only = argv.only ? new Set(String(argv.only).split(",")) : null;
  const picked = only
    ? exposed.filter((entry) => only.has(entry.id))
    : exposed.slice(0, Number(argv.n ?? 3));
  const results = [];
  for (const entry of picked) {
    const kase = seed.manifest().cases.find((row) => row.id === entry.id);
    const dir = seed.build(kase, ROOT);
    try {
      const diffFiles = parseUnifiedDiff(readUnifiedDiff({ ...DIFF_OPTIONS, root: dir }));
      const findingHunks = hunksHolding(diffFiles, entry.path,
        data.cases.find((row) => row.id === entry.id).needles
          .filter((needle) => needle.path === entry.path).map((needle) => needle.text));
      const build = buildDiffReview({ ...DIFF_OPTIONS, root: dir, title: entry.id, lazyLoad: false, app: true });
      // F7 steps block by block, not hunk by hunk, and spends an extra press on each file boundary hint, so
      // the press count is the diff's changed lines rather than its hunks. Enough to walk the whole change.
      const presses = diffFiles.reduce((sum, row) =>
        sum + row.hunks.reduce((n, hunk) => n + hunk.lines.filter((line) => line.kind !== "context").length, 0), 0)
        + diffFiles.length * 2;

      const before = await loadViewer(build.html, {});
      const reached = await stepThroughChanges(before, presses);
      try { before.window.close(); } catch { }

      const after = await loadViewer(build.html, {});
      // ⌘5 is asked the same question on both sides of the mark: does the panel know the file was dealt with?
      const readingBefore = await readingRowText(after, entry.path);
      after.window.setFileViewed(entry.path, true);
      await after.settle(20);
      const readingAfter = await readingRowText(after, entry.path);
      const hidden = Array.from(after.document.querySelectorAll(".d2h-file-wrapper.file-viewed"))
        .map((node) => node.dataset.file || node.querySelector(".d2h-file-name")?.textContent?.trim() || "");
      const reachedAfter = await stepThroughChanges(after, presses);
      try { after.window.close(); } catch { }

      const visited = (stops) => new Set(stops.filter((stop) => stop.path === entry.path).map((stop) => stop.hunk));
      results.push({
        id: entry.id,
        path: entry.path,
        hunks: entry.hunks,
        findingHunks,
        hunksVisitedUnmarked: [...visited(reached)].sort((a, b) => a - b),
        hunksVisitedAfterMark: [...visited(reachedAfter)].sort((a, b) => a - b),
        hiddenWrappers: hidden,
        readingRowUnchanged: readingBefore === readingAfter,
        readingRow: readingBefore,
        presses,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  printTable(
    ["case", "file", "hunks", "finding in", "F7 reaches, no mark", "F7 reaches, after the mark", "body hidden", "⌘5 row unchanged"],
    results.map((row) => [
      row.id, row.path, String(row.hunks), row.findingHunks.join(","),
      String(row.hunksVisitedUnmarked.length), String(row.hunksVisitedAfterMark.length),
      String(row.hiddenWrappers.length > 0), String(row.readingRowUnchanged),
    ]),
  );
  const lost = results.reduce((sum, row) => sum + row.hunksVisitedUnmarked.length - row.hunksVisitedAfterMark.length, 0);
  console.log(`\nOne mark after one finding removed ${lost} hunks from F7 across ${results.length} files, and `
    + `${results.filter((row) => row.readingRowUnchanged).length} of ${results.length} ⌘5 rows did not move, `
    + "change their reach number or change their sentence.");
  console.log("\nThe presence is the left column: the same key, the same number of presses, reaching those "
    + "hunks before the mark. Without it the right column would be a probe that forgot to press anything.");
  const after = buildSignature();
  if (after !== build) console.error(`INVALID: dist/ changed under this run (${build} -> ${after}).`);
  else console.error(`dist ${build}`);
  // Merged into the numbers file rather than printed and lost, so the satisfaction finding survives the run
  // the way the policy table does. Read-modify-write, because `measure` owns the rest of that file.
  const current = JSON.parse(readFileSync(NUMBERS, "utf8"));
  // Merged by case, so a run of one does not throw away the rows a previous run measured.
  const kept = current.satisfaction?.build === build
    ? (current.satisfaction.results ?? []).filter((row) => !results.some((fresh) => fresh.id === row.id))
    : [];
  current.satisfaction = { build, exposedCases: exposed.length, agentCases: band.length,
    hunksBehindAFinding: atRisk, results: [...kept, ...results] };
  writeFileSync(NUMBERS, `${JSON.stringify(current, null, 2)}\n`);
  console.error(`satisfaction -> ${NUMBERS}`);
  return results;
}

// What the panel paints for one file: its rank among the rows, its reach number and its sentence. The
// question is whether any of the three moves when the file is marked dealt with.
async function readingRowText(viewer, path) {
  viewer.document.dispatchEvent(new viewer.window.KeyboardEvent("keydown",
    { bubbles: true, code: "Digit5", key: "5", metaKey: true }));
  await viewer.settle(30);
  const rows = viewer.$all("#quick-open-results .reading-result");
  const at = rows.findIndex((node) => (node.getAttribute("title") || "").replace(/:\d+$/, "") === path);
  const text = at < 0 ? "(no row)" : `#${at + 1} reach=${rows[at].querySelector(".reading-reach").textContent} `
    + `${rows[at].querySelector(".reading-why").textContent}`;
  viewer.document.dispatchEvent(new viewer.window.KeyboardEvent("keydown",
    { bubbles: true, code: "Digit5", key: "5", metaKey: true }));
  await viewer.settle(20);
  return text;
}

// The hunk indices F7 steps through are global across the diff, so the file's own hunks are named by the
// same numbers the key reports.
function hunksHolding(diffFiles, path, texts) {
  const wanted = new Set(texts.map((text) => text.trim()));
  const out = [];
  let global = 0;
  for (const file of diffFiles) {
    for (const hunk of file.hunks) {
      if (file.displayPath === path
        && hunk.lines.some((line) => line.kind === "add" && wanted.has(line.text.trim()))) out.push(global);
      global += 1;
    }
  }
  return out;
}

function numbers(wide = false) {
  const NUMBERS = wide ? WIDE_NUMBERS : join(ROOT, "perf", "reading-protocol.json");
  if (!existsSync(NUMBERS)) {
    throw new Error(`${NUMBERS} is not there yet — run: node scripts/reading-protocol.mjs measure`);
  }
  return JSON.parse(readFileSync(NUMBERS, "utf8"));
}

const pct = (value) => `${(value * 100).toFixed(0)}%`;

// Three misses out of thirty-four is 9% and also anything from 2% to 24%. Printing the point estimate alone
// is how a table of 6% against 9% gets read as a difference. Wilson, because the normal interval is wrong
// at the ends and every interesting row here is near zero.
function wilson(hits, total) {
  if (!total) return "-";
  const z = 1.959964;
  const share = hits / total;
  const denominator = 1 + (z * z) / total;
  const centre = (share + (z * z) / (2 * total)) / denominator;
  const spread = (z * Math.sqrt((share * (1 - share)) / total + (z * z) / (4 * total * total))) / denominator;
  return `${pct(Math.max(0, centre - spread))}-${pct(Math.min(1, centre + spread))}`;
}

// The app's own ⌘5 rows, if the session that owns the app has dumped them. One file per case, named
// perf/reading-order-<case>.json, holding either an array of rows or { rows: [...] } with at least a path
// on each. Present files replace this script's offline order for that case and the disagreement is counted;
// absent ones change nothing, so this is a no-op until the dump exists.
// The wide run writes its own file, and reading the narrow one for a wide case is not a near miss: it
// substitutes the file list ⌘5 showed for the narrowed change — which is close to the narrowing itself —
// while every competing policy enumerates the whole commit. That scored ⌘5 at exactly its narrow numbers
// (41%, 15/37, median 64) on a corpus with eleven more multi-file cases, and the tell was the identity.
function appRows(id, wide) {
  const at = join(ROOT, "perf", wide ? `reading-order-${id}-wide.json` : `reading-order-${id}.json`);
  if (!existsSync(at)) return null;
  const parsed = JSON.parse(readFileSync(at, "utf8"));
  const rows = Array.isArray(parsed) ? parsed : parsed.rows;
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows.map((row) => String(row.path)).filter(Boolean);
}

// Which corpus this is comes off the data, never from a second argument. The first version took one, the
// caller in `report` did not pass it, and the narrow app rows were folded into the wide cases: ⌘5 was scored
// on the file list it showed for the narrowed change while every competitor enumerated the whole commit.
// The numbers file says which build it is, so that is what decides.
function foldInAppOrders(data) {
  const wide = data.wide === true;
  const disagreed = [];
  let found = 0;
  for (const kase of data.cases) {
    const order = appRows(kase.id, wide);
    if (!order) continue;
    found += 1;
    if (order.join("\n") !== kase.reading.lsp.order.join("\n")) {
      disagreed.push({ id: kase.id, app: order, offline: kase.reading.lsp.order });
    }
    kase.reading.lsp = { ...kase.reading.lsp, order, fromApp: true };
  }
  if (!found) return;
  console.log(`\n== ${found} case(s) re-scored against the app's own ⌘5 rows; `
    + `${disagreed.length} disagreed with the offline order ==\n`);
  for (const row of disagreed) {
    console.log(`${row.id}\n  app:     ${row.app.join(" > ")}\n  offline: ${row.offline.join(" > ")}`);
  }
}

function report(argv) {
  const data = numbers(argv.wide === "true");
  foldInAppOrders(data);
  const budget = Number(argv.budget ?? data.budget.headline);
  const bands = argv.band ? [argv.band] : ["agent"];
  for (const band of bands) {
    const cases = data.cases.filter((kase) => kase.band === band && kase.needles.length);
    const ordering = cases.filter((kase) => kase.files.length > 1);
    console.log(`\n== ${band} band, budget ${budget} shown lines, ${cases.length} cases `
      + `(${ordering.length} with more than one changed file) ==\n`);
    const rows = scoreAll(cases, budget);
    const orderingRows = scoreAll(ordering, budget);
    const head = ["policy", "miss", "95% CI", "missed", "miss (multi-file)", "needle miss", "median lines to needle", "never listed"];
    const body = rows.map((row, index) => [
      row.policy, pct(row.missRate), wilson(Math.round(row.missed), row.cases),
      `${row.missed.toFixed(row.policy === RANDOM_POLICY ? 1 : 0)}/${row.cases}`,
      `${pct(orderingRows[index].missRate)} (${orderingRows[index].missed.toFixed(row.policy === RANDOM_POLICY ? 1 : 0)}/${orderingRows[index].cases})`,
      row.needles ? pct(row.needleMissRate) : "-", row.medianCost === null ? "-" : String(row.medianCost), String(row.neverListed),
    ]);
    printTable(head, body);
  }
  console.log("\n== miss rate against budget, agent band ==\n");
  const cases = data.cases.filter((kase) => kase.band === "agent" && kase.needles.length);
  const sweep = data.budget.sweep ?? [100, 200, 400, 800, 1600];
  printTable(["policy", ...sweep.map(String)], POLICY_NAMES.map((name) => [
    name,
    ...sweep.map((value) => pct(scoreAll(cases, value).find((row) => row.policy === name).missRate)),
  ]));
  headToHead(cases, budget);
  discrimination(data);
}

// A miss rate is a count over cases, and two counts that differ by two cases out of thirty-four are not an
// answer. The pairing is: for each case, which policy got the reader to the finding for fewer lines. Ties
// carry no information and are dropped, which is the sign test, and the p is exact.
function signTest(wins, losses) {
  const n = wins + losses;
  if (!n) return 1;
  const choose = (total, pick) => {
    let value = 1;
    for (let at = 0; at < pick; at += 1) value = (value * (total - at)) / (at + 1);
    return value;
  };
  let tail = 0;
  for (let at = 0; at <= Math.min(wins, losses); at += 1) tail += choose(n, at);
  return Math.min(1, (2 * tail) / 2 ** n);
}

function headToHead(cases, budget) {
  const base = "kakapo5 (lsp)";
  console.log(`\n== every policy against ${base}, paired by case, ${cases.length} cases ==\n`);
  const rows = [];
  for (const name of POLICY_NAMES) {
    if (name === base || name === RANDOM_POLICY) continue;
    let cheaper = 0;
    let dearer = 0;
    let tie = 0;
    let hitsItMissed = 0;
    let missesItHit = 0;
    for (const kase of cases) {
      const scored = scoreCase(kase, budget);
      const mine = scored[name].firstCost ?? Infinity;
      const theirs = scored[base].firstCost ?? Infinity;
      if (mine < theirs) cheaper += 1; else if (mine > theirs) dearer += 1; else tie += 1;
      if (scored[name].hit && !scored[base].hit) hitsItMissed += 1;
      if (!scored[name].hit && scored[base].hit) missesItHit += 1;
    }
    rows.push([name, String(cheaper), String(dearer), String(tie),
      signTest(cheaper, dearer).toFixed(3), `${hitsItMissed} / ${missesItHit}`,
      signTest(hitsItMissed, missesItHit).toFixed(3)]);
  }
  // Two tests, and they answer different questions. The sign test on cost does not move with the budget,
  // because the cost of reaching a finding is a property of the order alone. The one on hits does: it is
  // the pairs where the budget fell between the two orders, which is the only place a budget can decide
  // anything. A table that prints only the first can never say "at this budget they separate".
  printTable(["policy", `cheaper than ${base}`, "dearer", "tie", "cost p",
    `hits where ${base} misses / the reverse`, "hit p"], rows);
}

// A miss rate equal to alphabetical's is two different things: an order that is as good as alphabetical, or
// an order that IS alphabetical. ⌘5's weight is outside*100 + (guard ? 0 : 10) + min(9, removed) and falls
// back on a.path.localeCompare(b.path), so a row that earns no reach and no guard ties with every other one
// and the panel sorts by name. This counts how often that happens.
function discrimination(data) {
  const multi = data.cases.filter((kase) => kase.files.length > 1);
  console.log(`\n== does ⌘5's weight discriminate? ${multi.length} cases with more than one changed file ==\n`);
  const rows = [];
  for (const engine of ["lsp", "index"]) {
    let alphabetical = 0;
    let flat = 0;
    let rowsSeen = 0;
    let rowsWithReach = 0;
    let caseWithReach = 0;
    for (const kase of multi) {
      const list = kase.reading[engine].rows;
      const sorted = list.map((row) => row.path).slice().sort((a, b) => a.localeCompare(b));
      if (sorted.join("\n") === list.map((row) => row.path).join("\n")) alphabetical += 1;
      const weights = new Set(list.map((row) => row.weight));
      if (weights.size <= 1) flat += 1;
      rowsSeen += list.length;
      const reaching = list.filter((row) => row.outside > 0).length;
      rowsWithReach += reaching;
      if (reaching) caseWithReach += 1;
    }
    rows.push([engine, `${flat}/${multi.length}`, `${alphabetical}/${multi.length}`,
      `${caseWithReach}/${multi.length}`, `${rowsWithReach}/${rowsSeen}`]);
  }
  printTable(["engine", "every row ties", "order is alphabetical", "a case with any reach", "rows with reach > 0"], rows);

  // ⌘5's premise is that the file whose change reaches furthest out is the one to read first. If that is
  // true, the file holding the defect sits near the top of a ranking by reach and near the middle of a
  // ranking by size. Both are read off the cases here rather than assumed.
  const ranks = { reach: [], size: [] };
  for (const kase of multi) {
    const needlePaths = new Set(kase.needles.map((needle) => needle.path));
    if (!needlePaths.size) continue;
    const place = (sorted) => {
      const at = sorted.findIndex((file) => needlePaths.has(file.path));
      return at < 0 ? null : at / Math.max(1, sorted.length - 1);
    };
    const byReach = kase.files.slice().sort((a, b) => b.outside - a.outside);
    const bySizeAsc = kase.files.slice().sort((a, b) => a.shown - b.shown);
    const reach = place(byReach);
    const size = place(bySizeAsc);
    if (reach !== null) ranks.reach.push(reach);
    if (size !== null) ranks.size.push(size);
  }
  const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : 0);
  console.log(`\nwhere the defect's file sits, 0 = first, 1 = last, 0.5 = no information (${ranks.reach.length} cases):`);
  console.log(`  ranked by reach (⌘5's own order):  ${mean(ranks.reach).toFixed(2)}`);
  console.log(`  ranked by size, smallest first:    ${mean(ranks.size).toFixed(2)}`);

  const dropped = data.cases.filter((kase) => kase.droppedByReadingOrder.length);
  const needlesInDropped = data.cases.filter((kase) =>
    kase.needles.some((needle) => kase.droppedByReadingOrder.includes(needle.path)));
  console.log(`\nfiles ⌘5 refuses to list: ${dropped.length} of ${data.cases.length} cases have at least one `
    + `(${dropped.reduce((sum, kase) => sum + kase.droppedByReadingOrder.length, 0)} files in all); `
    + `${needlesInDropped.length} of them hide a finding there.`);
  const regionCount = new Map();
  const regionNeedles = new Map();
  for (const kase of data.cases) {
    const needlePaths = new Set(kase.needles.map((needle) => needle.path));
    for (const file of kase.files) {
      for (const region of file.regions) {
        regionCount.set(region, (regionCount.get(region) ?? 0) + 1);
        if (needlePaths.has(file.path)) regionNeedles.set(region, (regionNeedles.get(region) ?? 0) + 1);
      }
    }
  }
  console.log("\n== where the findings actually are, by region ==\n");
  printTable(["region", "files in it", "of those, files holding a finding", "share"],
    REGION_DETECTORS.map(([id]) => {
      const total = regionCount.get(id) ?? 0;
      const hit = regionNeedles.get(id) ?? 0;
      return [id, String(total), String(hit), total ? pct(hit / total) : "-"];
    }));
}

function printTable(head, body) {
  const widths = head.map((cell, index) => Math.max(cell.length, ...body.map((row) => row[index].length)));
  const line = (cells) => cells.map((cell, index) =>
    index === 0 ? cell.padEnd(widths[index]) : cell.padStart(widths[index])).join("  ");
  console.log(line(head));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of body) console.log(line(row));
}

function regions() {
  const spec = protocol();
  printTable(["#", "region", "detected from a diff by"], spec.regions.map((region) => [
    String(region.order), region.id, region.detect,
  ]));
  console.log(`\nterminator: ${spec.terminator.rule}`);
}

function main() {
  const [command = "report", ...rest] = process.argv.slice(2);
  const argv = {};
  for (let at = 0; at < rest.length; at += 1) {
    if (!rest[at].startsWith("--")) continue;
    argv[rest[at].slice(2)] = rest[at + 1] && !rest[at + 1].startsWith("--") ? rest[at + 1] : "true";
  }
  if (command === "measure") return measure(argv);
  if (command === "measure-one") return measureOneCommand(argv);
  if (command === "satisfaction") return satisfaction(argv);
  if (command === "report") { report(argv); return undefined; }
  if (command === "regions") { regions(); return undefined; }
  throw new Error(`unknown command ${command}`);
}

if (process.argv[1] && process.argv[1].endsWith("reading-protocol.mjs")) {
  await main();
  // node:test registers a root hook when test/helpers/dom.mjs is imported, and it prints a TAP summary on
  // exit. The table is the output of this script; exiting here keeps the two from being read as one.
  //
  // Through the drain rather than straight out, because `measure-one` below writes a case's whole JSON as
  // one string and that is the shape `process.exit()` loses. `scripts/lib/exit.mjs` says why.
  await exitAfterFlush(process.exitCode ?? 0);
}
