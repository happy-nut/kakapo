#!/usr/bin/env node
// What is in front of the reader when the window has finished opening?
//
// A window opened on a pull request builds that pull request's review — the file wrappers are in the
// document and the compare pill names the two revisions — and leaves the reader in the source view on the
// file `openDefaultSourceFile` picked. `openRequestedPullRequest` runs after the window is built and shown
// (src/app-main.ts:1111), so the review at first paint is the checkout's own, and the viewer picks its
// first view from the diff that exists at that moment (src/viewer/05-keymap.js:655). When the pull request
// arrives, nothing moves the reader to it.
//
// It only shows when that first review is empty, which is the state of anyone who has just pulled and runs
// `kakapo <pr link>` to read someone's change. A clone whose default branch is behind its remote has a
// review of its own to show, lands on the diff, and hides this entirely — which is how two earlier readings
// of this came out wrong in both directions. `pullRequestClone` therefore resets the clone to the remote's
// default branch, and the control below counts the files git says the pull request has.
//
// Three launches of the same clone answer whether this is the pull-request path or merely a large review.
// `drive` exits at the end of each, so they are three runs of this file rather than one:
//
//   node .claude/skills/verify-kakapo/pr-first-screen.mjs                            # the pull request
//   KAKAPO_FIRST_SCREEN=plain node .claude/skills/verify-kakapo/pr-first-screen.mjs  # one changed file
//   KAKAPO_FIRST_SCREEN=big   node .claude/skills/verify-kakapo/pr-first-screen.mjs  # the same files, --base
//
// The pull-request run records its reading as a NOTE rather than asserting it, so that a list of
// scripts never holds one that is red on every run. The other two assert, and they are what gives the
// finding its meaning: the same files reached with `--base` open on the diff, so the size is not it.

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { drive, prSetup } from "./drive.mjs";

const asked = process.env.KAKAPO_FIRST_SCREEN || "pull-request";
if (!["plain", "big", "pull-request"].includes(asked)) {
  // A typo used to run the pull-request mode, which asserts nothing about the view, and the run then said
  // "all checks passed" to somebody who believed they had run a control.
  console.error(`KAKAPO_FIRST_SCREEN=${asked} is not one of plain, big, pull-request`);
  process.exit(2);
}
const WHICH = asked;
// `plain` is the cheap control and needs nothing from GitHub: one changed file in a clone of this
// checkout. Asking for the pull request anyway made the control unavailable whenever the expensive run was.
const setup = prSetup(process.argv, { local: WHICH === "plain" });
const { link: LINK, clone, repo } = setup;
// Read only where there is a pull request to have a size: destructuring would touch it in `plain` too, and
// `prSetup`'s local mode throws on that access rather than handing back a null to carry one step further.
const size = WHICH === "plain" ? null : setup.size;

let args = ["--pull-request", LINK];
if (WHICH === "big") {
  // The same files reached without the pull request. The working tree has to stand on the pull request's
  // own head, or `--base` compares the merge base to a tree still on the default branch: a different
  // review, which built nothing in two minutes and failed this script's own control.
  clone.git("checkout", "--quiet", "--detach", size.head);
  args = ["--base", size.mergeBase];
}
if (WHICH === "plain") {
  // Checked after the edit, where it can be false. Run before it, on a directory `git clone` has just
  // made, it was a check that could not fail — and the premise it names is exactly the one that matters:
  // the appended line has to be the whole review, whatever branch the checkout happens to be on.
  // One changed file, so that "which view is in front" has an answer at all. A window with no diff could
  // not give one either way.
  appendFileSync(join(clone.dir, "README.md"), "\n<!-- a line to review -->\n");
  const changed = clone.git("status", "--porcelain").split("\n").filter(Boolean);
  if (changed.length !== 1) {
    console.error(`the local clone has ${changed.length} changed files, so one of them is not the whole review:`);
    console.error(changed.join("\n"));
    process.exit(2);
  }
  args = [];
}
const wanted = WHICH === "plain" ? 1 : size.files;
console.log(`${WHICH}: expecting ${wanted} changed ${wanted === 1 ? "file" : "files"}`);

const firstScreen = `(() => {
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  return {
    wrappers: document.querySelectorAll('.d2h-file-wrapper').length,
    codeLines: Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
      .filter(e => e.getBoundingClientRect().height > 0).length,
    sourceView: box('#source-viewer'),
    sourceOn: (typeof sourceOpenPath === 'function' ? (sourceOpenPath() || '') : '(no reader)'),
    sidebar: box('#files-panel') ? 'files' : (box('#changes-panel') ? 'changes' : '(neither)'),
    refs: ((document.querySelector('.compare-refs') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
  };
})()`;

await drive(`pr-first-screen-${WHICH}`, repo, async (page, h) => {
  // Wait for the review this launch asked for, not for the window to stop moving. A pull request is
  // fetched after the window is shown, so a window that has settled has often settled on the default
  // review — 167 files against origin/main here — and reading it there measures the wait, not the app.
  let arrived = true;
  await h.until(`document.querySelectorAll('.d2h-file-wrapper').length === ${wanted} || false`, 180000)
    .catch(() => { arrived = false; });
  // Then let the first screen stop moving, so what is in front is what the reader is left with.
  let last = "";
  const deadline = Date.now() + 20000;
  for (;;) {
    const now = JSON.stringify(await page.evaluate(firstScreen));
    if (now === last) break;
    last = now;
    if (Date.now() > deadline) break;
    await new Promise((done) => setTimeout(done, 2000));
  }
  const seen = await page.evaluate(firstScreen);

  h.control(arrived && seen.wrappers === wanted,
    `the review this launch asks for is built — git counts ${wanted} changed ${wanted === 1 ? "file" : "files"}`,
    `${seen.wrappers} file wrappers, pill ${seen.refs || "(none)"}${arrived ? "" : " — it never reached that count in three minutes, so everything below is about some other review"}`);

  const inFront = seen.sourceView
    ? `the source view, on ${seen.sourceOn}`
    : `${seen.codeLines} lines of the review`;
  if (WHICH === "pull-request") {
    // Not a check. The app leaves the reader in the source view here, and a check would be red on every
    // run: a list of scripts where one is always red teaches people to read past red. The reading is
    // recorded instead, and the two launches below are what give it its meaning.
    h.note(`a window opened on a pull request puts ${inFront} in front of the reader`,
      `sidebar: ${seen.sidebar}; pill ${seen.refs}`);
    // And then a check, because a run that only notes things exits 0 whatever the window did. What is true
    // either way — before the first screen is fixed and after — is that one documented key brings the
    // reader to the review. F7 is that key (src/viewer/05-keymap.js:337).
    await page.key("F7", "F7", 118, 0);
    const reached = await h.until(`(() => {
      const el = document.querySelector('#source-viewer');
      const r = el && el.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) return false;
      const lines = Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
        .filter(e => e.getBoundingClientRect().height > 0).length;
      return lines > 0 ? lines : false;
    })()`, 60000).catch(() => 0);
    h.check(reached > 0,
      "and F7 brings the reader to the pull request's own review",
      reached > 0 ? `${reached} lines of the review` : "the diff never came up in a minute");
  } else {
    // Give the diff a bounded chance to paint before judging it, so that a slow first paint is not read as
    // a window that chose the wrong view. A timeout here is the assertion failing for the right reason.
    const landed = await h.until(`(() => {
      const el = document.querySelector('#source-viewer');
      const r = el && el.getBoundingClientRect();
      const sourceUp = Boolean(r && r.width > 0 && r.height > 0);
      const lines = Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
        .filter(e => e.getBoundingClientRect().height > 0).length;
      return (!sourceUp && lines > 0) ? lines : false;
    })()`, 60000).catch(() => 0);
    h.check(landed > 0,
      "a launch whose review is on the command line puts that review in front of the reader",
      landed > 0
        ? `${landed} lines of the review`
        : `${inFront}; sidebar: ${seen.sidebar} — the diff was never in front on its own in sixty seconds`);
  }
  await h.shot(`first-screen-${WHICH}`);
}, { args });
