#!/usr/bin/env node
// What is on the screen when `kakapo <pr link>` finishes opening?
//
// Every probe written against this window began by looking for a diff line and finding none, and the
// screenshot says why: the window comes up in the source view on README.md with the Files tree beside it.
// The review itself is built — 166 file wrappers are in the document and the compare pill names the two
// revisions — but the reader is not looking at it. This measures that directly, and asks the same of a
// plain launch of the same clone so that "a pull request lands here" can be told from "every window does".
//
//   node .claude/skills/verify-kakapo/pr-first-screen.mjs [pull-request-link]

import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drive } from "./drive.mjs";

const LINK = process.argv[2] || "https://github.com/happy-nut/kakapo/pull/197";
const [, owner, name, number] = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(LINK);
// "plain" is one changed file; "big" is the same 167-file diff the pull request shows but reached with
// `--base`, so that "a pull request lands on README" can be told from "a large review does".
const WHICH = ["plain", "big"].includes(process.env.KAKAPO_FIRST_SCREEN || "") ? process.env.KAKAPO_FIRST_SCREEN : "pull-request";

const dir = realpathSync(mkdtempSync(join(tmpdir(), `kakapo-verify-first${number}-`)));
const source = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
execFileSync("git", ["clone", "--quiet", source, dir], { stdio: "pipe" });
try { execFileSync("git", ["checkout", "--quiet", "main"], { cwd: dir, stdio: "pipe" }); } catch { }
execFileSync("git", ["remote", "set-url", "origin", `https://github.com/${owner}/${name}.git`], { cwd: dir, stdio: "pipe" });
// A plain launch of a clean clone has nothing to review, so give it one changed file: the question is which
// view is in front, and a window with no diff at all could not answer it either way.
let BIG_BASE = "";
if (WHICH === "big") {
  // The pull request's own merge base, reached without the pull request: the same files, the same size.
  execFileSync("git", ["fetch", "--quiet", "--no-tags", "origin",
    `+refs/pull/${number}/head:refs/kakapo/first/head`], { cwd: dir, stdio: "pipe" });
  BIG_BASE = execFileSync("git", ["merge-base", "refs/kakapo/first/head", "origin/main"],
    { cwd: dir, encoding: "utf8" }).trim();
  // Stand the working tree on the pull request's own head, so `--base` gives the same 167 files against the
  // same content. `--base` alone compares the merge base to a working tree that is still on main, which is
  // a different review and built nothing in two minutes — the control failed and said so.
  execFileSync("git", ["checkout", "--quiet", "--detach", "refs/kakapo/first/head"], { cwd: dir, stdio: "pipe" });
}
if (WHICH === "plain") {
  execFileSync("git", ["-c", "user.email=verify@kakapo.test", "-c", "user.name=kakapo verify",
    "commit", "--quiet", "--allow-empty", "-m", "a base to change from"], { cwd: dir, stdio: "pipe" });
  execFileSync("sh", ["-c", `printf '\\n<!-- a line to review -->\\n' >> ${JSON.stringify(join(dir, "README.md"))}`], { stdio: "pipe" });
}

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

await drive(`pr-first-screen-${WHICH}`, { dir }, async (page, h) => {
  // Give the window every chance to finish: wait for the review to be built, then let it stop moving.
  await h.until(`document.querySelectorAll('.d2h-file-wrapper').length > 0 || false`, 120000).catch(() => { });
  let last = "";
  const deadline = Date.now() + 40000;
  for (;;) {
    const now = JSON.stringify(await page.evaluate(firstScreen));
    if (now === last) break;
    last = now;
    if (Date.now() > deadline) break;
    await new Promise((done) => setTimeout(done, 2000));
  }
  const seen = await page.evaluate(firstScreen);

  h.control(seen.wrappers > 0, "the review is built — the diff's files are in the document",
    `${seen.wrappers} file wrappers, pill ${seen.refs || "(none)"}`);
  h.check(seen.codeLines > 0,
    "and a line of that diff is on the screen when the window has finished opening",
    `${seen.codeLines} code lines on screen; source view ${seen.sourceView ? "in front, on " + seen.sourceOn : "not shown"}; sidebar: ${seen.sidebar}`);
  h.check(seen.sourceView === false,
    "the reader is looking at the review rather than at a file the source view chose",
    `source view ${seen.sourceView ? "in front, on " + seen.sourceOn : "not in front"}`);
  await h.shot(`first-screen-${WHICH}`);
}, { args: WHICH === "pull-request" ? ["--pull-request", LINK] : WHICH === "big" ? ["--base", BIG_BASE] : [] });
