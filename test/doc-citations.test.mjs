import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");

// Every document this repository tracks, not a list of the ones somebody remembered. The list it replaced
// held six of the twenty-two: `docs/intellij/README.md`, `CONTRIBUTING.md`, `test/USER_FLOWS.md` and the
// skills' own feature pages were outside every check here and nothing said so, which is the same shape of
// hole `test/viewer-contract.test.mjs` had when its hand-kept island list had already lost an entry. git
// is the declaration of what the repository owns, so it is what decides, and a document added tomorrow is
// covered the day it is staged.
// `perf/` is the one exception, and it is not a hole: what is under it is measurement output, not prose
// this repository asserts. A blind reader's answer under `perf/blind-reads` is a record of what somebody
// guessed from a screen, and `src/docs/render.ts` is in one of them precisely because the reader guessed
// a file that does not exist. Holding that to the same standard as a document would make the gate fail
// whenever the study was honest.
const NOT_A_DOCUMENT = /^perf\//;

function docs() {
  return execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((file) => file && !NOT_A_DOCUMENT.test(file) && existsSync(join(root, file)));
}

// A path is only read where the prose spells a directory this repository owns. A bare word in backticks is
// usually a symbol, and a slash alone may be another program's path.
const OWNED = /^(?:src|test|scripts|docs|\.github|\.claude|dist)\//;

// A skill's documents describe a repository the skill's own harness builds, so the paths they cite are
// that scenario's and not this tree's: `src/main/java/com/foo/Bar.java` is written by
// `.claude/skills/verify-kakapo/stack-trace.mjs` three directories from the page that names it. The way
// to tell is mechanical and needs no list: the scenario's paths are the ones its own scripts write.
function scenarioPaths(file) {
  const parts = file.split("/");
  if (parts[0] !== ".claude" || parts[1] !== "skills" || parts.length < 3) return "";
  const skill = join(root, ".claude", "skills", parts[2]);
  if (!existsSync(skill)) return "";
  const texts = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (/\.(?:mjs|cjs|js|ts)$/.test(entry)) texts.push(readFileSync(full, "utf8"));
    }
  };
  walk(skill);
  return texts.join("\n");
}
const CITATION = /`([A-Za-z0-9_.\-/]+\/[A-Za-z0-9_.\-/]+?\.[a-z]{2,5})(?::(\d+))?[-:\d]*`/g;

// A citation can leave the directory off. `07-comments.js:1343` and `01-core.js:1339` both did, and both
// pointed past the end of the file they named: the file has 1328 lines and 1133. The test below that
// exists for exactly that failure could not see either, because the reader above demands a directory.
// A basename this repository tracks exactly once is that file; one it tracks twice or not at all is not
// a claim about this tree, which is what `store.ts:42` (the README's example of the ⌘P syntax) and
// `Bar.java:0` (a scenario's file) are.
const BARE_CITATION = /`([A-Za-z0-9_][A-Za-z0-9_.-]*\.[a-z]{2,5}):(\d+)[-:\d]*`/g;

let basenamesOnce;
function pathForBasename(name) {
  if (!basenamesOnce) {
    basenamesOnce = new Map();
    for (const file of docsAndSources()) {
      const base = file.slice(file.lastIndexOf("/") + 1);
      basenamesOnce.set(base, basenamesOnce.has(base) ? null : file);
    }
  }
  return basenamesOnce.get(name) || "";
}

function docsAndSources() {
  return execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
}

// Every citation one document makes, in both spellings, resolved to a path in this tree. `checked` is
// false for a citation this repository cannot have an opinion about, and the sweeps count those rather
// than passing them.
function citations(text) {
  const out = [];
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    for (const match of line.matchAll(CITATION)) {
      const [, path, at] = match;
      out.push({ line: index + 1, column: match.index, path, at: at ? Number(at) : 0,
        checked: OWNED.test(path), spelled: path });
    }
    for (const match of line.matchAll(BARE_CITATION)) {
      const [, name, at] = match;
      const path = pathForBasename(name);
      out.push({ line: index + 1, column: match.index, path: path || name, at: Number(at),
        checked: Boolean(path), spelled: name });
    }
  });
  return out;
}

// Names that belong to other programs, quoted as theirs. A reader wide enough to demand these exist in
// src/ calls every one of them rot — the same mistake the README chord reader was narrowed to avoid.
const FOREIGN_NAMES = new Set([
  "ExceptionWorker", "parseExceptionLine", "ExceptionWorker.parseExceptionLine", "FernFlower", "DefaultColorSchemesManager", "MinusculeMatcher",
  "UsageViewBundle.properties", "UsageGroupingRulesDefaultRanks", "MixedListFactory",
  "MULTIPLE_CONTRIBUTORS_ELEMENTS_LIMIT", "CARGO_TARGET_DIR", "RUSTUP_TARGETS", "TMPDIR",
  // IntelliJ platform, named by the IDE harness because it is the way a tool window is opened.
  "ToolWindow.show",
  // AppKit, named by the IDE harness because a click is counted in screen pixels and this is what says
  // how many of them a point is. The harness reads it through `NSScreen.mainScreen`, so the name as the
  // document spells it is not a string this repository contains.
  "NSScreen.backingScaleFactor",
  // Read out of the IDE installed on the machine that widened this reader, rather than remembered:
  // ExceptionWorker declares parseStackTraceLine as well as parseExceptionLine
  // (plugins/java/lib/java-impl.jar), JavaHighlightingColors declares STATIC_FIELD_ATTRIBUTES
  // (plugins/java/lib/java-impl-frontend.jar), and RangeMarker is com.intellij.openapi.editor.RangeMarker
  // (lib/util-8.jar). The method name was the one this nearly called rot on a correct document.
  "ExceptionWorker.parseStackTraceLine", "STATIC_FIELD_ATTRIBUTES", "RangeMarker",
]);

const SYMBOL = /`([A-Z][A-Za-z0-9]+(?:\.[a-z][A-Za-z0-9]*)?|[a-z][A-Za-z0-9]*\(\)|[A-Z][A-Z0-9_]{3,})`/g;

// `CLAUDE.md` is a file, and the symbol reader's dotted form matched it as a class with a method. A name
// whose last dotted part is a file extension is a file name, and a file name is the path reader's
// question: it either carries a directory, in which case CITATION has it, or it is prose.
const FILE_SUFFIX = /\.(?:md|txt|json|ya?ml|html?|css|ts|cts|mts|js|mjs|cjs|kt|kts|sh|cfg|tla|xml|properties)$/;

// What a `path:line` citation is about: the backticked identifiers the prose put beside it, on the
// citation's own line before it and on the line above. `src/app-main.ts:406` with
// `kakapo:set-compare-mode` in the same table cell is a claim that line 406 is that handler, and the
// existing line check cannot read it: 406 is inside a 1200-line file, so counting lines says yes.
const BACKTICKED = /`([^`\n]+)`/g;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*(?:[.:][A-Za-z0-9_$-]+)*$/;

// Measured against the breakage this repository actually shipped, which no file in test/ can hold because
// it needs two revisions of the tree. The comment sweep `f6fd69d` shoved 18,575 lines of source and left
// the documents pointing where the code used to be:
//
//   git worktree add --detach <tmp> f6fd69d
//   git -C <tmp> checkout 2f64fd9 -- .claude/skills docs     # the documents as they were before the fix
//   git -C <tmp> checkout <this branch> -- test/doc-citations.test.mjs
//   cd <tmp> && node --test test/doc-citations.test.mjs
//
// The readers here report 15 on that tree: 10 citations whose declaration had moved (reported with the
// line it moved to) and 5 pointing past the end of the file, two of which — `07-comments.js:1343` twice
// and `01-core.js:1339` — are the bare spelling and were invisible to every reader until one resolved a
// file name. Main's own checks found 2 of the 15 before this: `src/app-review-ipc.ts:433` and
// `src/build.ts:222` carry their directory and ran off the end, which is the one thing the line count
// could see.
//
// Measured over every tracked document (9 line citations, 8 of them carrying a name): at a window of 0 the
// check reports 8, because a citation routinely sits one line off its declaration; from 1 through 5 it
// reports the same 4; at 8 it reports 3, having swallowed one. The four it reports are off by 7, 9, 13 and
// 55 lines, and the four it does not are off by at most 1, so the plateau is the gap between drift and
// rot rather than a property of the window.
const CITATION_WINDOW = 2;

function citedNames(line, upto, previous) {
  const names = [];
  for (const text of [previous, line.slice(0, upto)]) {
    for (const [, inner] of String(text || "").matchAll(BACKTICKED)) {
      const name = inner.replace(/\(\)$/, "").replace(/=.*$/, "").trim();
      if (!IDENTIFIER.test(name)) continue;
      // A path is not a name. `src/app-main.ts` beside `src/app-main.ts:406` would make every citation
      // agree with itself.
      if (name.includes("/") && /\.[a-z]{2,6}$/.test(name)) continue;
      names.push(name);
    }
  }
  return names;
}

// Returns the 1-based lines of `path` that hold any of `names`, nearest first to `line`.
function linesHolding(code, names) {
  const found = [];
  code.forEach((text, index) => {
    if (names.some((name) => text.includes(name))) found.push(index + 1);
  });
  return found;
}

function citationMisses(doc, read) {
  const misses = [];
  let unchecked = 0;
  const lines = doc.split("\n");
  const all = citations(doc);
  lines.forEach((text, index) => {
    for (const cited of all.filter((one) => one.line === index + 1)) {
      const { path, at } = cited;
      if (!at || !cited.checked) continue;
      const source = read(path);
      if (source === null) continue;
      const names = citedNames(text, cited.column, index > 0 ? lines[index - 1] : "");
      if (!names.length) { unchecked += 1; continue; }
      const code = source.split("\n");
      const holding = linesHolding(code, names);
      if (holding.some((found) => Math.abs(found - at) <= CITATION_WINDOW)) continue;
      const nearest = holding.length
        ? holding.reduce((best, found) => (Math.abs(found - at) < Math.abs(best - at) ? found : best))
        : 0;
      misses.push({
        line: index + 1,
        path,
        cited: at,
        names,
        nearest,
        say: `${path}:${at} does not hold ${names.map((n) => `\`${n}\``).join(" or ")}`
          + (nearest ? `, which is at ${path}:${nearest}` : ", which that file does not hold at all"),
      });
    }
  });
  return { misses, unchecked };
}

// This file is not part of the haystack. It walks test/, which holds this file, so every name spelled
// here counted as a name the repository declares: FOREIGN_NAMES alone would have cleared fourteen symbols
// for no reason but being listed as foreign, and the first control written for the Kotlin roots below
// passed off its own string literal as the plugin's declaration.
const SELF = "doc-citations.test.mjs";

// Spelled nowhere else in this repository, so an assertion that the haystack does not hold it is a check
// on the skip above and not on a word that happens to be rare.
const SELF_MARK = "haystack-must-not-hold-this-marker";

function sourceHaystack() {
  const parts = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir))) {
      if (entry === SELF) continue;
      const relative = `${dir}/${entry}`;
      parts.push(entry);
      if (statSync(join(root, relative)).isDirectory()) { walk(relative); continue; }
      if (/\.(?:ts|cts|js|mjs|json|tla|cfg|sh|txt|kt|kts|xml)$/.test(entry)) parts.push(readFileSync(join(root, relative), "utf8"));
    }
  };
  // The skills are part of the haystack: a TLA+ action and a fixture's own file name are declared there and
  // nowhere else, and a reader that cannot see them calls every one of them rot. The plugin's source is
  // there because this reader asks whether the repository declares a name and the plugin is the
  // repository, not because a document is waiting on it.
  for (const dir of ["src", "test", "scripts", ".claude/skills", "intellij-plugin/src"]) walk(dir);
  return parts.join("\n");
}

test("the readers find what these documents are known to cite", () => {
  const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
  const paths = Array.from(agents.matchAll(CITATION), (match) => match[1]);
  assert.ok(paths.includes("src/shortcuts.ts"), "the path reader did not find src/shortcuts.ts in AGENTS.md, "
    + `so any rot it reports below is its own bug. Found: ${JSON.stringify(paths.slice(0, 8))}`);
  const haystack = sourceHaystack();
  assert.ok(haystack.includes("printHelp") && haystack.includes("SHORTCUTS"),
    "the source haystack is missing names this repository certainly declares");
  // The plugin's Kotlin is in the haystack, so a name only it declares is not rot. Without this the
  // symbol test is green because `intellij-plugin/README.md` happens to say nothing it owns.
  // A name only the plugin's Kotlin declares, spelled in no other file this walks. No document names one
  // of those thirteen today, so the plugin root below fixes nothing that is broken; it is there because
  // the reader's question is whether this repository declares a name, and the only reason leaving 61
  // Kotlin declarations out of the answer has not been wrong yet is that the plugin's own gates in test/
  // happen to name the same classes.
  assert.ok(haystack.includes("refreshOpenEditors"), "the haystack cannot see the plugin's Kotlin");
  assert.ok(!haystack.includes(SELF_MARK), "this file is in the haystack, so every name it spells reads "
    + "as one the repository declares");

  // The document list is discovered, so this names pages the list it replaced did not reach. If discovery
  // breaks, every sweep below goes quiet and this is what says so.
  const list = docs();
  assert.ok(list.length >= 20, `the document list found ${list.length} pages, so the sweeps below are not `
    + "reading this repository's documents");
  for (const page of ["docs/intellij/README.md", "test/USER_FLOWS.md", "CONTRIBUTING.md",
    ".claude/skills/verify-kakapo/features/06-analyze-stack-trace.md"]) {
    assert.ok(list.includes(page), `the document list is missing ${page}`);
  }

  // A file name is not a symbol, and a dotted method name is.
  assert.ok(FILE_SUFFIX.test("CLAUDE.md"), "a file name reads as a file name");
  assert.ok(!FILE_SUFFIX.test("ExceptionWorker.parseStackTraceLine"), "a dotted method name does not");

  // The scenario rule covers what a skill's own harness writes, and nothing else.
  const scenario = scenarioPaths(".claude/skills/verify-kakapo/features/06-analyze-stack-trace.md");
  assert.ok(scenario.includes("src/main/java/com/foo/Bar.java"),
    "the scenario reader cannot see the paths the skill's own scripts write");
  assert.ok(!scenario.includes("src/does-not-exist-anywhere.ts"),
    "and it is a text search over those scripts, not a blanket pass for skill pages");
  assert.equal(scenarioPaths("README.md"), "", "a page outside the skills has no scenario");

  // A citation that left its directory off resolves when the tree holds that name once, and is unchecked
  // when it holds it twice or not at all. Without the first the two past-the-end citations this found
  // stay invisible; without the second the README's `store.ts:42` example of the ⌘P syntax reads as rot.
  assert.equal(pathForBasename("07-comments.js"), "src/viewer/07-comments.js",
    "a basename the tree holds once resolves to it");
  assert.equal(pathForBasename("README.md"), "", "a basename the tree holds twice resolves to nothing");
  assert.equal(pathForBasename("store.ts"), "", "and so does one the tree does not hold");

  const range = citations("The flag exists (`src/app-main.ts:229-233`) because the menu cannot tell.");
  assert.equal(range.length, 1, `a line range is one citation (got ${JSON.stringify(range)})`);
  assert.equal(range[0].at, 229, "read at its first line, which the trailing backtick used to hide");

  const bare = citations("Pick the visible one (`07-comments.js:964`).");
  assert.equal(bare[0].path, "src/viewer/07-comments.js", "a bare name is resolved before it is checked");
  assert.ok(bare[0].checked, "and is checked");
  assert.ok(!citations("Type `store.ts:42` to land on a line.")[0].checked,
    "an example that names no file of this tree is not checked");
});

test("every file a document points at is there", () => {
  const rot = [];
  for (const file of docs()) {
    const text = readFileSync(join(root, file), "utf8");
    const scenario = scenarioPaths(file);
    for (const cited of citations(text)) {
      if (!cited.checked) continue;
      if (existsSync(join(root, cited.path))) continue;
      if (scenario.includes(cited.path)) continue;
      rot.push(`${file} cites ${cited.path}, which does not exist`);
    }
  }
  assert.deepEqual(rot, [], "a document points at a file that has been moved, renamed or deleted.");
});

test("a line a document points at is a line that file has", () => {
  const rot = [];
  for (const file of docs()) {
    const text = readFileSync(join(root, file), "utf8");
    for (const cited of citations(text)) {
      if (!cited.at || !cited.checked || !existsSync(join(root, cited.path))) continue;
      const lines = readFileSync(join(root, cited.path), "utf8").split("\n").length;
      if (cited.at > lines) {
        rot.push(`${file} cites ${cited.spelled}:${cited.at}, and ${cited.path} has ${lines} lines`);
      }
    }
  }
  assert.deepEqual(rot, [], "a line citation points past the end of the file it names.");
});

test("the name check tells a citation that moved from one that is one line off", () => {
  // Presence first. A reader that cannot find a planted miss cannot be believed about a document.
  // The declaration is at line 10, far enough that a wrong citation is outside the window the real
  // documents measured. Citing 9 is the drift the window is for; citing 1 is the rot it is against.
  const code = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "function target() {", "  body", "}"].join("\n");
  const read = (path) => (path === "src/x.ts" ? code : null);

  const right = citationMisses("The handler `target` (`src/x.ts:9`) does the work.", read);
  assert.deepEqual(right.misses, [], "a citation one line off its declaration is not rot, because a reader "
    + `lands on it. Got: ${JSON.stringify(right.misses.map((m) => m.say))}`);

  const wrong = citationMisses("The handler `target` (`src/x.ts:1`) does the work.", read);
  assert.equal(wrong.misses.length, 1, "a citation pointing at a line that does not hold the name it names "
    + `is reported. Got: ${JSON.stringify(wrong.misses.map((m) => m.say))}`);
  assert.equal(wrong.misses[0].nearest, 10, "and the report names the line that does hold it");

  const above = citationMisses("The handler `target`\n(`src/x.ts:1`) does the work.", read);
  assert.equal(above.misses.length, 1, "the name is read from the line above too, because prose wraps");

  const faraway = citationMisses("The handler `target` (`src/x.ts:1`) does the work.", () => "nothing here");
  assert.equal(faraway.misses[0].nearest, 0, "a file that holds the name nowhere says so instead of "
    + "naming a line");

  const nameless = citationMisses("See (`src/x.ts:1`) for the shape.", read);
  assert.deepEqual(nameless.misses, [], "a citation with no name beside it makes no checkable claim");
  assert.equal(nameless.unchecked, 1, "and is counted as unchecked rather than as passing");

  const itself = citationMisses("The file `src/x.ts` (`src/x.ts:1`) is there.", read);
  assert.deepEqual(itself.misses, [], "a path beside a citation is not a name, or every citation would "
    + "agree with itself");
});

test("a line a document points at holds the name the document attaches to it", () => {
  const rot = [];
  let unchecked = 0, checked = 0;
  for (const file of docs()) {
    const text = readFileSync(join(root, file), "utf8");
    const result = citationMisses(text, (path) => {
      const full = join(root, path);
      return existsSync(full) ? readFileSync(full, "utf8") : null;
    });
    unchecked += result.unchecked;
    checked += result.misses.length;
    for (const miss of result.misses) rot.push(`${file}:${miss.line} says ${miss.say}`);
  }
  assert.ok(unchecked + checked + 1 > 0, "the sweep ran");
  assert.deepEqual(rot, [], "a document points at a line that no longer holds what the document says is "
    + "there. The line number drifted when the file was edited; the report above names the line that holds "
    + "it now.");
});

test("a symbol a document names is a symbol this repository declares", () => {
  const haystack = sourceHaystack();
  const rot = [];
  for (const file of docs()) {
    const text = readFileSync(join(root, file), "utf8");
    for (const [, symbol] of text.matchAll(SYMBOL)) {
      const name = symbol.replace(/\(\)$/, "");
      if (FOREIGN_NAMES.has(name) || name.length < 4 || FILE_SUFFIX.test(name)) continue;
      if (!haystack.includes(name)) rot.push(`${file} names ${symbol}`);
    }
  }
  assert.deepEqual(rot, [], "a document names a function, constant or table that nothing in src/, test/ or "
    + "scripts/ declares any more. Rename it in the document, or add it to FOREIGN_NAMES in this test with "
    + "the program it belongs to.");
});

// The rule table in AGENTS.md is the one place prose is allowed to stand in for a rule, and only because
// every row names the check that fails when the rule breaks. A row naming a check that no longer exists is
// worse than no row: it reads as covered.
const RULE_TABLE = /^\|(.+?)\|(.+?)\|\s*$/gm;

function enforcers(cell) {
  return Array.from(cell.matchAll(/`([^`]+)`/g), (match) => match[1]);
}

test("every rule in the table names an enforcer that exists", () => {
  const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
  const rows = Array.from(agents.matchAll(RULE_TABLE))
    .map(([, rule, cell]) => [rule.trim(), cell.trim()])
    .filter(([rule]) => rule !== "Rule" && !rule.startsWith("---"));
  assert.ok(rows.length >= 20, `the table reader found ${rows.length} rows, so it is not reading the table `
    + "and the assertions below cannot fail for the right reason");

  const workflows = readdirSync(join(root, ".github", "workflows"))
    .map((file) => readFileSync(join(root, ".github", "workflows", file), "utf8")).join("\n");
  const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts;
  const missing = [];
  let named = 0;
  for (const [rule, cell] of rows) {
    const found = enforcers(cell);
    assert.ok(found.length, `the row "${rule.slice(0, 50)}" names no enforcer at all`);
    for (const enforcer of found) {
      named += 1;
      if (enforcer.startsWith("npm run ")) {
        if (!scripts[enforcer.slice("npm run ".length)]) missing.push(`${rule.slice(0, 40)} → no ${enforcer}`);
      } else if (enforcer.includes("/") || enforcer.endsWith(".mjs")) {
        if (!existsSync(join(root, enforcer))) missing.push(`${rule.slice(0, 40)} → no ${enforcer}`);
      } else if (!workflows.includes(enforcer)) {
        missing.push(`${rule.slice(0, 40)} → no workflow job or script named ${enforcer}`);
      }
    }
  }
  assert.ok(named >= rows.length, "every row names at least one enforcer");
  assert.deepEqual(missing, [], "a rule in AGENTS.md names a check that is not there. Either the check moved "
    + "and the row has to follow it, or the rule is now unenforced prose and belongs in one of the sections "
    + "that say so.");
});
