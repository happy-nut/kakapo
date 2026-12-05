#!/usr/bin/env node
// After ⌥U, is there a key that gives a pull-request window its own review back?
//
// A walk through the compare chords leaves the pull request and does not come back, which alone does not
// say whether ⌥A is broken or whether a pull-request window simply is not in any of the menu's four modes.
// So this reads the row the menu ticks (`aria-checked`, which
// `renderCompareMenu` writes from the mode the window reports, src/viewer/21-compare-menu.js:53) before and
// after each press, and tries every way back a reader has: ⌥A, the menu row itself, and ⌥L.
//
//   node .claude/skills/verify-kakapo/pr-compare-back.mjs [pull-request-link]

import { diffSettler, drive, prSetup } from "./drive.mjs";

const { link: LINK, clone, expected, repo } = prSetup();

const look = `(() => ({
  files: document.querySelectorAll('.d2h-file-wrapper').length,
  refs: ((document.querySelector('.compare-refs') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
  rows: document.querySelectorAll('#compare-menu .compare-menu-row[data-mode]').length,
  ticked: Array.from(document.querySelectorAll('#compare-menu .compare-menu-row[data-mode]'))
    .filter(r => r.getAttribute('aria-checked') === 'true')
    .map(r => r.getAttribute('data-mode')).join(',') || '(no row ticked)',
}))()`;

await drive("pr-compare-back", repo, async (page, h) => {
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
  const settle = diffSettler(page);
  // A diff that never settled has been read half-built, so the reading says nothing about the app. Each
  // caller records that here rather than letting a count taken mid-rebuild stand as a verdict.
  let unsettled = 0;
  const rest = async (ms = 60000) => {
    const now = await settle(ms);
    if (now.timedOut) unsettled += 1;
    return now;
  };
  // Returns once the pill is no longer the one it was handed, or says it never changed.
  // Built with a plain concatenation rather than a nested template: an escaped `${...}` inside the literal
  // reached the page verbatim, the page threw a SyntaxError, `.catch` swallowed it, and this returned at
  // once instead of waiting — so the wait added to stop an early reading was not waiting at all.
  // Either the framing changed or it did not, and both are answers: on a clean, up-to-date checkout ⌥A
  // builds the same diff as ⌥U and leaves the same pill, so a long wait for a change burns its whole
  // window and the swallowed timeout then looks like a settled reading. Ten seconds, and the caller is
  // told which it was.
  const leftBehind = async (was, files) => {
    const expr = "(() => {"
      + "const refs = ((document.querySelector('.compare-refs') || {}).textContent || '')"
      + ".replace(/\\s+/g, ' ').trim();"
      + "const n = document.querySelectorAll('.d2h-file-wrapper').length;"
      + "return (refs !== " + JSON.stringify(was) + " || n !== " + JSON.stringify(files) + ")"
      + " ? (refs + ' / ' + n) : false;"
      + "})()";
    return h.until(expr, 10000).catch(() => "");
  };
  const say = (s) => `${s.files} files · ${s.refs} · ${s.rows} menu rows · ticked: ${s.ticked}`;

  // `rest()` returns once the window has been still for four seconds, and a window still fetching a pull
  // request is still on the checkout's own review for longer than that. Wait for the count git named.
  let arrived = true;
  await h.until(`document.querySelectorAll('.d2h-file-wrapper').length === ${expected} || false`, 180000)
    .catch(() => { arrived = false; });
  await rest();
  const launched = await read("launch");
  // The menu's own rows, before anything is said about which of them is ticked. Without this, a selector
  // that stops matching reads as "no row ticked" and the run records that as a finding about the app —
  // the absence-without-a-presence AGENTS.md names as the way six probes blamed the app for their own bugs.
  h.control(launched.rows >= 4,
    "the compare menu has its rows, so which of them is ticked is a question that can be asked",
    `${launched.rows} rows`);
  h.control(arrived && launched.files === expected,
    `the pull request opens with the ${expected} files git counts for it`, say(launched));
  // A pull request sets `options.target`, and the mode derivation turns any target into `other`
  // (src/app-review-ipc.ts:367), which has no row. So the control that exists to say what the diff measures
  // against says nothing on the window where the question matters most. The menu is not lying — it makes no
  // claim — which is why the model checker is quiet about it and why this is written down here instead.
  // Not a check. A check here would pass only while the menu has no row for a pull request, so a fix would
  // turn this script red and the red would argue for reverting the fix. The reading is recorded instead.
  h.note(launched.ticked === "(no row ticked)"
    ? `the compare menu ticks no row on a pull-request window — ${say(launched)}`
    : `the compare menu now ticks ${launched.ticked} on a pull-request window — ${say(launched)}`);

  await page.key("Dead", "KeyU", 85, 1);
  // Four seconds of stillness is "settled" and also "the rebuild has not started": clearing and rebuilding
  // a 166-file diff can be silent for longer than that. Wait for the window to leave the framing it was in
  // — a fact — and only then let it settle.
  await leftBehind(launched.refs, launched.files);
  await rest();
  const uncommitted = await read("after ⌥U");
  h.check(uncommitted.ticked === "uncommitted",
    "⌥U moves the window to the uncommitted row", say(uncommitted));

  await page.key("Dead", "KeyA", 65, 1);
  await leftBehind(uncommitted.refs, uncommitted.files);
  await rest();
  const pressedAll = await read("after ⌥A");
  // ⌥A is not broken: it answers "all changes on this branch". On a checkout that is up to date with a
  // clean tree that is nothing to show, and the menu ticks `uncommitted` because the diff it built really
  // is HEAD against the working tree — so the row to assert is "a row that describes what is on screen",
  // which is this repository's own promise, and not the name of the key that was pressed.
  // Not a check. After ⌥U the `uncommitted` row is ticked, and on a checkout that is up to date with a
  // clean tree ⌥A builds the same diff and leaves the same row ticked — so "a row is ticked" is already
  // true before the press and cannot fail for it. What this run can assert about the compare chords is
  // further down: ⌥U moves the window, ⌥L brings the pull request back, and no reading was taken from a
  // diff that was still rebuilding.
  h.note(`after ⌥A the menu ticks ${pressedAll.ticked}`, say(pressedAll));
  h.note(pressedAll.refs === launched.refs
    ? `⌥A keeps the pull request — ${say(pressedAll)}`
    : `⌥A leaves the pull request for the branch's own changes, and nothing on the screen says so — `
      + `${launched.refs} (${launched.files} files) → ${pressedAll.refs} (${pressedAll.files} files)`);
  await h.shot("after-alt-a");

  // The menu row is the other thing a reader can reach for. `pick` is the handler the click runs, so this is
  // the row and not a bridge around it.
  {
    await page.evaluate(`window.__kakapoCompareMenu.refresh()`);
    await page.evaluate(`window.__kakapoCompareMenu.open()`);
    await h.until(`!document.getElementById('compare-menu').classList.contains('hidden')`);
    await h.click("#compare-menu .compare-menu-row[data-mode='all']");
    // The same guard the chord presses have: four seconds of stillness is a settled window and also one
    // whose rebuild has not begun, and a reading taken then is recorded as a fact about the app.
    await leftBehind(pressedAll.refs, pressedAll.files);
    await rest();
    const clicked = await read("after clicking the All changes row");
    h.note(clicked.refs === launched.refs
      ? `the All changes row goes back to the pull request — ${say(clicked)}`
      : `no row in the menu goes back to the pull request — All changes gives the branch again, ${say(clicked)}`);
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
      // Not `page.type`: that helper fires its `input` event at `#quick-open-input` (app-harness.mjs:100),
      // which is a different field and may not be in the document at all. The text goes in and the prompt
      // is told about it.
      await page.send("Input.insertText", { text: LINK });
      await page.evaluate(`(() => {
        const el = document.querySelector('#pr-prompt .pr-prompt-input');
        if (el) el.dispatchEvent(new Event('input', { bubbles: true }));
        return Boolean(el);
      })()`);
      await page.key("Enter", "Enter", 13, 0);
      // The fetch takes longer than the four seconds of stillness `rest` settles on, and a window that has
      // not moved for four seconds is often a window still on the previous review. Wait for the count git
      // named, the way the launch step does, and let a timeout be the thing that says it never came back.
      await h.until(`document.querySelectorAll('.d2h-file-wrapper').length === ${expected} || false`, 180000)
        .catch(() => { });
      await rest(90000);
      const reopened = await read("after ⌥L and the link again");
      h.check(reopened.files === launched.files && reopened.refs === launched.refs,
        "and re-entering the link puts the pull request back in this window", say(reopened));
      await h.shot("after-alt-l");
    }
  }
  // Asserted whatever else happened: a reading taken from a half-built diff is not a reading, and burying
  // this inside the ⌥L branch meant a run that never got there kept its mid-rebuild counts as verdicts.
  h.check(unsettled === 0,
    "every reading in this run was taken from a diff that had stopped rebuilding",
    `${unsettled} reading(s) were taken after a settle timed out`);
}, { args: ["--pull-request", LINK] });
