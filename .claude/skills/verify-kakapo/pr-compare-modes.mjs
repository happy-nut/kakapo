#!/usr/bin/env node
// Does changing the compare mode on a pull-request window give the review back?
//
// The keyboard walk through PR #197 ended with ⌥A leaving the diff empty, but it had pressed ⌥A, ⌥U and ⌥T
// a second and a half apart, which is not something a reader does to an 84,000-line diff. This asks the
// question one mode at a time and watches the file count for two minutes, so "it rebuilt slowly" and "it
// never came back" are told apart instead of being read off one impatient sample.
//
//   node .claude/skills/verify-kakapo/pr-compare-modes.mjs [pull-request-link]

import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drive } from "./drive.mjs";

const LINK = process.argv[2] || "https://github.com/happy-nut/kakapo/pull/197";
const [, owner, name, number] = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(LINK);
const dir = realpathSync(mkdtempSync(join(tmpdir(), `kakapo-verify-cmp${number}-`)));
const source = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
execFileSync("git", ["clone", "--quiet", source, dir], { stdio: "pipe" });
// The clone inherits whichever branch this checkout is on, and ⌥A and ⌥T are answers about the branch the
// window sits on: left on a feature branch they measure that branch against itself and report nothing.
// Standing the clone on the default branch is what a reviewer's own checkout looks like.
try { execFileSync("git", ["checkout", "--quiet", "main"], { cwd: dir, stdio: "pipe" }); } catch { }
execFileSync("git", ["remote", "set-url", "origin", `https://github.com/${owner}/${name}.git`], { cwd: dir, stdio: "pipe" });

const state = `(() => ({
  files: document.querySelectorAll('.d2h-file-wrapper').length,
  refs: ((document.querySelector('.compare-refs') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
}))()`;

await drive("pr-compare-modes", { dir }, async (page, h) => {
  // Watch for up to two minutes, reporting when the count last moved, so a slow rebuild reads as slow and
  // an empty review reads as empty.
  const settle = async (label, want, ms = 120000) => {
    const started = Date.now();
    let last = null;
    let lastChangeAt = started;
    for (;;) {
      const now = await page.evaluate(state);
      const key = `${now.files}|${now.refs}`;
      if (key !== last) { last = key; lastChangeAt = Date.now(); }
      if (want(now) && Date.now() - lastChangeAt > 3000) {
        return { ...now, afterMs: Date.now() - started };
      }
      if (Date.now() - started > ms) return { ...now, afterMs: Date.now() - started, timedOut: true };
      await new Promise((done) => setTimeout(done, 500));
    }
  };

  const opened = await settle("launch", (s) => s.files > 1);
  h.control(opened.files > 100 && !opened.timedOut,
    `the pull request opens with its files in it`, `${opened.files} files, ${opened.refs}, settled after ${opened.afterMs}ms`);

  // ⌥U is "uncommitted". The clone has no uncommitted work, so an empty review here is the right answer and
  // the interesting question is only whether ⌥A gives the pull request back afterwards.
  await page.key("Dead", "KeyU", 85, 1);
  const uncommitted = await settle("⌥U", (s) => /Working tree/.test(s.refs));
  h.check(!uncommitted.timedOut && uncommitted.files === 0,
    "⌥U answers with the working tree, which is empty in a fresh clone",
    `${uncommitted.files} files, ${uncommitted.refs}, settled after ${uncommitted.afterMs}ms`);
  await h.shot("uncommitted");

  await page.key("Dead", "KeyA", 65, 1);
  const back = await settle("⌥A", (s) => s.files > 1);
  h.check(!back.timedOut && back.files === opened.files,
    "⌥A gives the pull request's own review back",
    `${back.files} files (opened with ${opened.files}), ${back.refs}, settled after ${back.afterMs}ms`);
  await h.shot("back-to-the-pull-request");

  await page.key("Dead", "KeyT", 84, 1);
  const tip = await settle("⌥T", (s) => s.refs !== back.refs);
  h.check(!tip.timedOut, "⌥T answers with a branch tip comparison",
    `${tip.files} files, ${tip.refs}, settled after ${tip.afterMs}ms`);

  await page.key("Dead", "KeyA", 65, 1);
  const again = await settle("⌥A again", (s) => s.files > 1);
  h.check(!again.timedOut && again.files === opened.files,
    "and ⌥A gives it back a second time, after a mode that is not the working tree",
    `${again.files} files, ${again.refs}, settled after ${again.afterMs}ms`);
  await h.shot("back-again");
}, { args: ["--pull-request", LINK] });
