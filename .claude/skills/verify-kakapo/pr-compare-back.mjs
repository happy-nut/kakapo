#!/usr/bin/env node
// After ⌥U, is there a key that gives a pull-request window its own review back?
//
// `pr-compare-modes.mjs` measured that ⌥A does not: two minutes after the press the window still held ⌥U's
// diff and ⌥U's pill. That alone does not say whether ⌥A is broken or whether a pull-request window simply
// is not in any of the menu's four modes, so this reads the row the menu ticks (`aria-checked`, which
// `renderCompareMenu` writes from the mode the window reports, src/viewer/21-compare-menu.js:53) before and
// after each press, and tries every way back a reader has: ⌥A, the menu row itself, and ⌥L.
//
//   node .claude/skills/verify-kakapo/pr-compare-back.mjs [pull-request-link]

import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drive } from "./drive.mjs";

const LINK = process.argv[2] || "https://github.com/happy-nut/kakapo/pull/197";
const [, owner, name, number] = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(LINK);
const dir = realpathSync(mkdtempSync(join(tmpdir(), `kakapo-verify-back${number}-`)));
const source = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
execFileSync("git", ["clone", "--quiet", source, dir], { stdio: "pipe" });
try { execFileSync("git", ["checkout", "--quiet", "main"], { cwd: dir, stdio: "pipe" }); } catch { }
execFileSync("git", ["remote", "set-url", "origin", `https://github.com/${owner}/${name}.git`], { cwd: dir, stdio: "pipe" });

const look = `(() => ({
  files: document.querySelectorAll('.d2h-file-wrapper').length,
  refs: ((document.querySelector('.compare-refs') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
  ticked: Array.from(document.querySelectorAll('#compare-menu .compare-menu-row[data-mode]'))
    .filter(r => r.getAttribute('aria-checked') === 'true')
    .map(r => r.getAttribute('data-mode')).join(',') || '(no row ticked)',
}))()`;

await drive("pr-compare-back", { dir }, async (page, h) => {
  const read = async (label) => {
    // The menu has to be rendered for its ticks to mean anything, and opening it is what a reader does to
    // find out what the window is showing.
    await page.evaluate(`window.__kakapoCompareMenu.refresh()`);
    await page.evaluate(`window.__kakapoCompareMenu.open()`);
    await h.until(`!document.getElementById('compare-menu').classList.contains('hidden')`);
    const now = await page.evaluate(look);
    await page.key("Escape", "Escape", 27, 0);
    return { label, ...now };
  };
  const rest = async (ms = 60000) => {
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
      if (Date.now() - lastChangeAt > 4000) return;
      if (Date.now() - started > ms) return;
      await new Promise((done) => setTimeout(done, 500));
    }
  };
  const say = (s) => `${s.files} files · ${s.refs} · ticked: ${s.ticked}`;

  await rest();
  const launched = await read("launch");
  h.control(launched.files > 100, "the pull request opens with its files in it", say(launched));
  // A pull request sets `options.target`, and the mode derivation turns any target into `other`
  // (src/app-review-ipc.ts:367), which has no row. So the control that exists to say what the diff measures
  // against says nothing on the window where the question matters most. The menu is not lying — it makes no
  // claim — which is why the model checker is quiet about it and why this is written down here instead.
  h.check(launched.ticked === "(no row ticked)",
    "the compare menu ticks no row at all on a pull-request window, because a pull request is not one of its four modes",
    say(launched));

  await page.key("Dead", "KeyU", 85, 1);
  await rest();
  const uncommitted = await read("after ⌥U");
  h.check(uncommitted.ticked === "uncommitted",
    "⌥U moves the window to the uncommitted row", say(uncommitted));

  await page.key("Dead", "KeyA", 65, 1);
  await rest();
  const pressedAll = await read("after ⌥A");
  // ⌥A is not broken: it answers "all changes on this branch" and the menu ticks `all` to say so. It is
  // simply a different review from the pull request's, and close enough in size to be mistaken for it.
  h.check(pressedAll.ticked === "all" && pressedAll.files > 0,
    "⌥A answers with the branch's own changes and ticks the row that describes them", say(pressedAll));
  h.check(pressedAll.refs !== launched.refs,
    "which is not the pull request, and nothing on the screen says the pull request has been left",
    `pull request ${launched.refs} (${launched.files} files) → ⌥A ${pressedAll.refs} (${pressedAll.files} files)`);
  await h.shot("after-alt-a");

  // The menu row is the other thing a reader can reach for. `pick` is the handler the click runs, so this is
  // the row and not a bridge around it.
  {
    await page.evaluate(`window.__kakapoCompareMenu.refresh()`);
    await page.evaluate(`window.__kakapoCompareMenu.open()`);
    await h.until(`!document.getElementById('compare-menu').classList.contains('hidden')`);
    await h.click("#compare-menu .compare-menu-row[data-mode='all']");
    await rest();
    const clicked = await read("after clicking the All changes row");
    h.check(clicked.refs !== launched.refs,
      "the menu has no row that goes back to the pull request either — All changes gives the branch again",
      say(clicked));
    await h.shot("after-clicking-all");

    // Last candidate: ⌥L is how the pull request was reached in the first place, and `openPullRequestIn`
    // takes the window's own state (src/app-main.ts:370), so it should re-frame this window rather than
    // open another. If this is the only way back, it is the one to tell a reader about.
    await page.key("Dead", "KeyL", 76, 1);
    const prompt = await h.until(`(() => {
      const el = document.querySelector('#pr-prompt .pr-prompt-input');
      return el ? 'prompt open' : false;
    })()`, 20000).catch(() => false);
    h.check(prompt === "prompt open", "⌥L opens the pull-request prompt", String(prompt));
    if (prompt) {
      await page.evaluate(`(() => {
        const el = document.querySelector('#pr-prompt .pr-prompt-input');
        el.focus();
        return true;
      })()`);
      await page.type(LINK);
      await page.key("Enter", "Enter", 13, 0);
      await rest(90000);
      const reopened = await read("after ⌥L and the link again");
      h.check(reopened.files === launched.files,
        "and re-entering the link puts the pull request back in this window", say(reopened));
      await h.shot("after-alt-l");
    }
  }
}, { args: ["--pull-request", LINK] });
