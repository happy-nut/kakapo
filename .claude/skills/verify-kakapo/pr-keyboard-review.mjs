#!/usr/bin/env node
// A reviewer opens a real pull request and reads it with nothing but the keyboard.
//
// Every other script here builds a fixture of a handful of files, which is the right shape for asking
// whether one feature works. It cannot ask whether the reading keys still work on the thing they were
// built for: an agent-sized pull request, fetched from GitHub, where one file is 49,000 lines of JSON and
// the diff has 166 of them. The keys are driven in the order a reviewer presses them, and each chord is
// one row, so a chord that does nothing is named rather than ending the run.
//
// What this cannot answer: a chord the application menu holds never reaches the page, and CDP's input
// layer is below the menu, so every chord here is delivered whether or not Electron would have eaten it
// first. `test/menu-accelerators.test.mjs` is the instrument for that question.
//
// Four checks in the first draft of this file could not fail. `h.until` returns the first truthy value and
// an empty array is truthy, so "⌘5 opens the reading order" passed on zero rows; `n >= 0 ? … : false` and
// `visible(a) || visible(b) || 'nothing visible'` are true whatever the window does. Every answer below is
// a count or a string compared against something, and `nothing()` is the only way to say "no".
//
//   node .claude/skills/verify-kakapo/pr-keyboard-review.mjs [pull-request-link]

import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drive } from "./drive.mjs";

const LINK = process.argv[2] || "https://github.com/happy-nut/kakapo/pull/197";
const match = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(LINK);
if (!match) {
  console.error(`not a pull request link: ${LINK}`);
  process.exit(2);
}
const [, owner, name, number] = match;

// The clone is local (hardlinked, seconds) but its remote is the real GitHub URL, because the app fetches
// `refs/pull/<n>/head` from whatever `origin` points at. Reviewing inside the operator's own checkout
// would write this run's comments into it: they live in the reviewed repository's git directory on purpose.
const dir = realpathSync(mkdtempSync(join(tmpdir(), `kakapo-verify-pr${number}-`)));
const source = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe", encoding: "utf8" }).trim();
execFileSync("git", ["clone", "--quiet", source, dir], { stdio: "pipe" });
// The clone inherits whichever branch this checkout is on, and ⌥A and ⌥T are answers about the branch the
// window sits on: left on a feature branch they measure that branch against itself and report nothing.
// Standing the clone on the default branch is what a reviewer's own checkout looks like.
try { execFileSync("git", ["checkout", "--quiet", "main"], { cwd: dir, stdio: "pipe" }); } catch { }
git("remote", "set-url", "origin", `https://github.com/${owner}/${name}.git`);
console.log(`reviewing ${LINK} in ${dir} (on ${git("rev-parse", "--abbrev-ref", "HEAD")})`);

const paths = `Array.from(document.querySelectorAll('.d2h-file-wrapper')).map(e => e.dataset.path)`;
const pill = `(document.querySelector('.compare-refs') || {}).textContent`;
// A reading of the window that can say "no": every helper returns false when the thing is absent, and the
// only truthy answers are counts and strings a check then compares.
const shown = (sel) => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return (r.width > 0 && r.height > 0) ? 'shown' : false;
})()`;
const caretAt = `(() => {
  const i = hunkIndexAtCaret();
  if (i === null || i === undefined || i < 0) return '(no hunk)';
  return (hunkPathAt(i) || '(no path)') + '#' + i;
})()`;

await drive("pr-keyboard-review", { dir }, async (page, h) => {
  // One chord at a time, and a chord that throws is a row rather than the end of the run.
  const chord = async (label, press, confirm, verdict) => {
    try {
      await press();
      const value = await confirm();
      const ok = verdict ? verdict(value) : Boolean(value);
      h.check(ok, label, typeof value === "string" ? value.slice(0, 120) : JSON.stringify(value).slice(0, 160));
      return value;
    } catch (error) {
      h.check(false, label, `threw: ${String(error.message).replace(/\s+/g, " ").slice(0, 150)}`);
      return null;
    }
  };
  const esc = () => page.key("Escape", "Escape", 27, 0);
  // ⌘5, ⌘6 and ⌘7 decline while the sidebar tree holds focus (`treeFocusIndex >= 0`, src/viewer/05-keymap.js:265),
  // which is IntelliJ's behaviour and not a defect. A click on a code line is how a reviewer leaves the tree,
  // and without it the next chord's "nothing happened" would be this script's own fault.
  // A diff of 166 files holds code lines that are laid out at zero height until their file is materialised,
  // so "50 matched, 0 of them on screen" is a click that arrived before the pane had finished re-rendering
  // rather than a diff with nothing in it.
  const standInTheDiff = async () => {
    await h.until(`Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
      .filter(e => e.getBoundingClientRect().height > 0).length || false`, 40000);
    await h.click(".d2h-code-line-ctn", 0);
  };

  // ── the pull request is open before any key is pressed ────────────────────────────────────────────
  // `waitForReviewReady` answers "a diff is painted", and the first one painted is HEAD→Working tree:
  // the PR's own diff replaces it a moment later. Reading the file list at the earlier moment reports an
  // empty review, which is what the first draft of this script did.
  const opened = await h.until(`(() => {
    const n = document.querySelectorAll('.d2h-file-wrapper').length;
    return n > 1 ? n : false;
  })()`, 120000);
  h.control(opened > 100, `the review opened on pull request #${number}`, `${opened} files`);
  const refs = await page.evaluate(pill);
  h.control(/→/.test(refs || ""), "and the compare pill names the two revisions it measures", String(refs).trim());
  await h.shot("pr-opened");

  // ── ⌘5 the reading order ──────────────────────────────────────────────────────────────────────────
  // A row's `title` is its path and line; `.reading-reach` is how far outside itself the change reaches,
  // and `·` means the servers have not answered for that row yet (src/viewer/30-reading-order.js:309).
  // The list appears at once with every reach unknown, so the order read at that moment is not an order:
  // the chip carries `is-loading` until the scan settles, and both readings are worth having.
  const readOrder = `Array.from(document.querySelectorAll('#quick-open-results .reading-result')).slice(0, 8)
    .map(e => ((e.querySelector('.reading-reach') || {}).textContent || '?') + ' ' + (e.getAttribute('title') || '?'))`;
  const early = await chord("⌘5 opens a list of the changed files straight away",
    () => page.key("5", "Digit5", 53, 4),
    () => h.until(`(() => {
      const rows = ${readOrder};
      return rows.length ? rows : false;
    })()`, 60000),
    (rows) => Array.isArray(rows) && rows.length > 4);
  const settled = await chord("and it settles into a reach-ranked order once the servers answer",
    async () => { },
    () => h.until(`(() => {
      const chip = document.querySelector('.quick-open-filter');
      if (chip && chip.classList.contains('is-loading')) return false;
      const rows = ${readOrder};
      return rows.length ? rows : false;
    })()`, 180000),
    (rows) => Array.isArray(rows) && rows.length > 4 && rows.filter((r) => r.startsWith("·")).length < rows.length);
  if (Array.isArray(early) && Array.isArray(settled)) {
    h.check(early.join("|") !== settled.join("|"),
      "the order the reader is shown first is not the order it ends on",
      `first: ${early[0]}  →  settled: ${settled[0]}`);
    h.check(!/reading-protocol-wide/.test(settled[0] || ""),
      "and the 49,000-line perf JSON is not what it opens with", `top: ${settled.slice(0, 3).join(" | ")}`);
  }
  // The list re-ranks under the reader while the servers answer, and the preview beside it is rendered from
  // `quickItems[quickActive]` (src/viewer/03-quick-open.js:810). A preview left on the file that used to be
  // at that index would show the reader one file while the list points at another.
  const pairing = await page.evaluate(`(() => {
    const row = document.querySelector('#quick-open-results .reading-result.active')
      || document.querySelector('#quick-open-results .reading-result');
    const head = document.querySelector('#quick-open-preview .qp-head, #quick-open-preview .qp-empty');
    if (!row || !head) return { row: row ? 'row' : 'no row', head: head ? 'head' : 'no preview head' };
    return {
      row: (row.getAttribute('title') || '').split(':')[0],
      head: head.textContent.trim().split(':')[0],
      active: row.classList.contains('active'),
    };
  })()`);
  h.check(Boolean(pairing.row) && pairing.row === pairing.head,
    "the preview beside the list is the file the list is pointing at",
    `row ${pairing.row} (active: ${pairing.active}) vs preview ${pairing.head}`);
  await h.shot("reading-order");
  await esc();

  // ── ⌘2 / ⌘1 the sidebar's two tabs ────────────────────────────────────────────────────────────────
  await chord("⌘2 shows the Changes tab, with every changed file in it",
    () => page.key("2", "Digit2", 50, 4),
    () => h.until(`(() => {
      if (!(${shown("#changes-panel")})) return false;
      const n = document.querySelectorAll('#changes-panel .change-row').length;
      return n ? n : false;
    })()`),
    (n) => n === opened);
  await h.shot("changes-tab");
  // ⌘1 is not a sidebar toggle. On a visible diff `activateFilesView` opens the file the caret is in as
  // source (src/viewer/05-keymap.js:53), so the diff's code lines correctly go off the screen — asking for
  // one straight afterwards is a check that cannot pass, and it took two runs to stop blaming the app.
  await chord("⌘1 shows the Files tab and takes the main pane to the source view",
    () => page.key("1", "Digit1", 49, 4),
    () => h.until(`(() => {
      if (!(${shown("#files-panel")})) return false;
      return (${shown("#source-viewer")}) ? 'files tab, source view' : 'files tab, diff still up';
    })()`, 40000),
    (v) => v === "files tab, source view");
  await h.shot("files-tab-source-view");
  // The way back is not ⌘2. `filesChangesTab` calls `activateChangesView(false)` (src/viewer/05-keymap.js:114)
  // and that argument is `navigateToDiff`, so the branch that would call `showDiffView` is skipped on
  // purpose: ⌘2 moves the sidebar and leaves the source view where it is. F7 is what returns the reader to
  // the diff, which is worth knowing because the asymmetry is invisible from the keys themselves.
  await chord("⌘2 moves the sidebar back to Changes and deliberately leaves the source view up",
    () => page.key("2", "Digit2", 50, 4),
    () => h.until(`(() => {
      if (!(${shown("#changes-panel")})) return false;
      return (${shown("#source-viewer")}) ? 'changes tab, still in source' : 'changes tab, back in the diff';
    })()`, 20000),
    (v) => typeof v === "string" && v.startsWith("changes tab"));
  await chord("F7 is the key that brings the reader back to the diff",
    () => page.key("F7", "F7", 118, 0),
    () => h.until(`Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
      .filter(e => e.getBoundingClientRect().height > 0).length || false`, 40000),
    (n) => n > 0);

  // ── F7 / ⇧F7 walking the change ───────────────────────────────────────────────────────────────────
  // `setActive` scrolls, and a sample taken in the same millisecond as the keypress reads the stop the
  // caret is leaving. Read in a loop until it moves and the repeat becomes a stall worth reporting rather
  // than a race: the first draft of this file reported 0,0,1,2,3,3 and both repeats were this.
  const stepUntilItMoves = async (mods) => {
    const before = await page.evaluate(caretAt);
    await page.key("F7", "F7", 118, mods);
    const deadline = Date.now() + 6000;
    for (;;) {
      const now = await page.evaluate(caretAt);
      if (now !== before) return now;
      if (Date.now() > deadline) return `${now} (did not move in 6s)`;
      await new Promise((done) => setTimeout(done, 150));
    }
  };
  await standInTheDiff();
  try {
    const forward = [];
    for (let i = 0; i < 6; i += 1) forward.push(await stepUntilItMoves(0));
    h.check(new Set(forward).size === forward.length && !forward.some((s) => s.includes("did not move")),
      "F7 reaches a change it has not been to yet on every press", forward.join(" → "));
    await h.shot("f7-walk");
    const back = [];
    for (let i = 0; i < 3; i += 1) back.push(await stepUntilItMoves(8));
    h.check(back[2] === forward[2],
      "⇧F7 walks back over the same stops", `${back.join(" → ")} — expected to land on ${forward[2]}`);
  } catch (error) {
    h.check(false, "F7 / ⇧F7 walk the change", `threw: ${String(error.message).slice(0, 140)}`);
  }

  // ── ⌘B and ⌥F7 on a symbol inside the diff ────────────────────────────────────────────────────────
  // A 166-file diff materialises a file's body when the reader reaches it (`materializeBody`,
  // src/viewer/01-core.js:452). `scrollIntoView` from a probe is not how a reader reaches it and did not
  // fill the body in 40 seconds; the row in the Changes list is the path a reader actually takes.
  const target = (await page.evaluate(paths)).find((p) => /^src\/.*\.ts$/.test(p));
  h.control(Boolean(target), "the PR changed a TypeScript file under src/, so there is a symbol to ask about", target || "(none)");
  if (target) {
    const sel = `.d2h-file-wrapper[data-path="${target}"] .d2h-code-line-ctn`;
    const lines = await chord(`clicking ${target} in the Changes list brings its body onto the screen`,
      async () => {
        await page.key("2", "Digit2", 50, 4);
        await h.until(`${shown("#changes-panel")}`);
        const nth = await page.evaluate(`(() => {
          const rows = Array.from(document.querySelectorAll('#changes-panel .change-row'));
          return rows.findIndex(r => (r.dataset.file || r.getAttribute('title') || '').indexOf(${JSON.stringify(target)}) >= 0);
        })()`);
        if (nth < 0) throw new Error(`${target} has no row in the Changes list`);
        await h.click("#changes-panel .change-row", nth);
      },
      () => h.until(`(() => {
        const n = Array.from(document.querySelectorAll(${JSON.stringify(sel)}))
          .filter(e => e.getBoundingClientRect().height > 0).length;
        return n ? n : false;
      })()`, 40000),
      (n) => n > 0);

    if (lines) {
      await chord("⌘B answers on a name in the diff",
        async () => {
          await h.click(sel, 2);
          await page.key("b", "KeyB", 66, 4);
        },
        () => h.until(`(() => {
          const peek = document.getElementById('semantic-peek');
          if (peek && !peek.classList.contains('hidden')) {
            return 'usages popup, ' + document.querySelectorAll('#semantic-peek-results .semantic-peek-item').length + ' rows';
          }
          if (typeof sourceOpenPath === 'function' && sourceOpenPath()) return 'jumped to ' + sourceOpenPath();
          return false;
        })()`, 45000),
        (v) => typeof v === "string" && /rows|jumped/.test(v));
      await h.shot("cmd-b");
      await esc();

      await chord("⌥F7 opens Find Usages with results in it",
        async () => {
          await h.click(sel, 2);
          await page.key("F7", "F7", 118, 1);
        },
        () => h.until(`(() => {
          if (!(${shown("#usages")})) return false;
          const n = document.querySelectorAll('#usages-results .usage-row, #usages-results .usage-line, #usages-results li').length;
          return n ? ('rows: ' + n) : 'panel open, no rows';
        })()`, 45000),
        (v) => typeof v === "string" && v.startsWith("rows:"));
      await h.shot("find-usages");
      await esc();
    }
  }

  // ── ⌘9 the history ────────────────────────────────────────────────────────────────────────────────
  await chord("⌘9 opens the git history",
    () => page.key("9", "Digit9", 57, 4),
    () => h.until(`(() => {
      if (!(${shown("#history-view")})) return false;
      const n = document.querySelectorAll('#history-list .history-row, #history-list li, #history-list > *').length;
      return n ? n : false;
    })()`, 40000),
    (n) => n > 0);
  await h.shot("history");
  await esc();

  // ── ⌘F find in file, then ⌘G ──────────────────────────────────────────────────────────────────────
  await standInTheDiff();
  await chord("⌘F focuses the find field",
    () => page.key("f", "KeyF", 70, 4),
    () => h.until(`document.activeElement && document.activeElement.id ? document.activeElement.id : false`),
    (v) => v === "file-find-input");
  await chord("and typing into it counts the matches, which ⌘G steps through",
    async () => {
      for (const ch of "const") await page.char(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
      const first = await page.evaluate(`(document.getElementById('file-find-count') || {}).textContent || ''`);
      await page.key("g", "KeyG", 71, 4);
      return first;
    },
    async () => {
      const text = await page.evaluate(`(document.getElementById('file-find-count') || {}).textContent || ''`);
      return /^\s*\d+\s*\/\s*\d+/.test(text) ? text.trim() : false;
    },
    (v) => Boolean(v));
  await h.shot("find-in-file");
  await esc();

  // ── ⇧⇧ Search Everywhere ──────────────────────────────────────────────────────────────────────────
  await chord("⇧⇧ opens Search Everywhere",
    async () => {
      await page.key("Shift", "ShiftLeft", 16, 8);
      await page.key("Shift", "ShiftLeft", 16, 8);
    },
    () => h.until(shown("#quick-open")),
    (v) => v === "shown");
  await chord("and it answers a name typed into it",
    () => page.type("reading-protocol"),
    () => h.until(`(() => {
      const n = document.querySelectorAll('#quick-open-results > *').length;
      return n ? n : false;
    })()`),
    (n) => n > 0);
  await h.shot("search-everywhere");
  await esc();

  // ── a comment, written with the keyboard, on a line of the pull request ────────────────────────────
  await chord("⇧/ opens the composer prefilled with the line the caret is on",
    async () => {
      await standInTheDiff();
      await page.key("?", "Slash", 191, 8);
    },
    () => h.until(`(() => {
      const el = document.activeElement;
      return (el && el.classList && el.classList.contains('mc-input')) ? (el.value || '(empty)') : false;
    })()`),
    (v) => /^@\S+#L\d+/.test(String(v)));
  await chord("⌘Enter writes it, and it reaches the record on disk",
    async () => {
      for (const ch of "ok") await page.char(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
      await page.key("Enter", "Enter", 13, 4);
    },
    () => h.until(`window.kakapoComments.read().then(r => r.records.length || false)`),
    (n) => n === 1);
  await h.shot("comment-written");

  await chord("⌘⇧/ opens the hand-off dock holding it",
    () => page.key("/", "Slash", 191, 12),
    () => h.until(`(() => {
      const n = document.querySelectorAll('#mc-merged-panel .mc-merged-card').length;
      return n ? n : false;
    })()`),
    (n) => n === 1);
  await h.shot("hand-off");
  await esc();

  // ── the compare modes: a reviewer re-frames what the pull request is measured against ─────────────
  // Changing the mode tears the diff down and builds another one, and an 84,000-line diff does not do that
  // in the second and a half the first draft of this file allowed: every mode read 0 files, including the
  // one that had just shown 166. Wait for the count to stop moving instead, and `pr-compare-modes.mjs`
  // asks the same question one mode at a time with two minutes for each.
  const settleDiff = async (ms = 120000) => {
    const started = Date.now();
    let last = null;
    let lastChangeAt = started;
    for (;;) {
      const now = await page.evaluate(`(() => ({
        files: document.querySelectorAll('.d2h-file-wrapper').length,
        refs: ((document.querySelector('.compare-refs') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
      }))()`);
      const key = `${now.files}|${now.refs}`;
      if (key !== last) { last = key; lastChangeAt = Date.now(); }
      if (Date.now() - lastChangeAt > 4000) return { ...now, afterMs: Date.now() - started };
      if (Date.now() - started > ms) return { ...now, afterMs: Date.now() - started, timedOut: true };
      await new Promise((done) => setTimeout(done, 500));
    }
  };
  const framings = {};
  for (const [label, code, vk] of [["⌥A", "KeyA", 65], ["⌥U", "KeyU", 85], ["⌥T", "KeyT", 84]]) {
    await page.key("Dead", code, vk, 1);
    framings[label] = await settleDiff();
    h.check(/→|↔/.test(framings[label].refs) && !framings[label].timedOut,
      `${label} re-frames the diff and says what it now measures`,
      `${framings[label].files} files — ${framings[label].refs} (settled after ${framings[label].afterMs}ms)`);
  }
  // ⌥A is "All changes" on the branch the window sits on, which is not the pull request even when the two
  // are nearly the same size. `pr-compare-back.mjs` holds that measurement and the one key that goes back.
  h.check(framings["⌥A"].files > 100 && framings["⌥A"].refs !== refs,
    "⌥A is the branch's own review rather than the pull request's",
    `${framings["⌥A"].files} files — ${framings["⌥A"].refs}; the pull request was ${refs}`);
  h.check(framings["⌥U"].files === 0,
    "⌥U is the working tree, which a fresh clone leaves empty", `${framings["⌥U"].files} files`);
  await h.shot("compare-modes");

  // ── ⌘6 and ⌘7, which open the launcher in their own mode rather than a panel of their own ─────────
  await page.key("Dead", "KeyA", 65, 1);
  const restored = await settleDiff();
  h.check(restored.files > 100, "⌥A answers again after the other two modes, with the branch review",
    `${restored.files} files — ${restored.refs} (settled after ${restored.afterMs}ms)`);
  for (const [label, key, code, vk] of [["⌘6 opens the problems list", "6", "Digit6", 54], ["⌘7 opens the endpoints list", "7", "Digit7", 55]]) {
    await standInTheDiff();
    await chord(label,
      () => page.key(key, code, vk, 4),
      () => h.until(`(() => {
        if (!(${shown("#quick-open")})) return false;
        const mode = document.getElementById('quick-open-mode');
        return mode && mode.textContent.trim() ? mode.textContent.replace(/\\s+/g,' ').trim() : 'open, mode label empty';
      })()`, 25000),
      (v) => typeof v === "string" && v !== "open, mode label empty");
    await esc();
  }
  await h.shot("launcher-modes");

  await chord("⌘E lists recent files",
    () => page.key("e", "KeyE", 69, 4),
    () => h.until(shown("#quick-open"), 15000),
    (v) => v === "shown");
  await esc();
  await chord("⌘P searches files by name",
    () => page.key("p", "KeyP", 80, 4),
    () => h.until(shown("#quick-open"), 15000),
    (v) => v === "shown");
  await esc();
}, { args: ["--pull-request", LINK] });
