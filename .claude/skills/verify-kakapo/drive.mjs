import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO = join(here, "..", "..", "..");

const harness = await import(join(REPO, "scripts/lib/app-harness.mjs"));
export const { PORT, sleep } = harness;

// A value safe to put inside an attribute selector. `CSS.escape` lives in the page, not here.
export function cssValue(text) { return String(text).replace(/["\\]/g, "\\$&"); }

// One way to put a run's directory back: the clone and the mirror the app wrote for it. Written out in
// four places before this, and the four had already drifted — `refuse()` removed the directory and left
// the mirror, which is the leak the mirror handling exists to stop.
export function removeRun(dir) {
  if (!dir) return;
  try { rmSync(dir, { recursive: true, force: true }); } catch { }
  const mirror = mirrorFor(dir);
  if (mirror) { try { rmSync(mirror, { recursive: true, force: true }); } catch { } }
}

// The mirror's path is `dist/workspace-data.js`'s to compute, and a signal handler cannot `await import`,
// so it is loaded once here. It is also optional: a top-level import that throws takes every script in this
// folder down before it can say anything, and `dist/` is gitignored, so a fresh clone has none.
let workspaceDataDirectory = null;
try {
  ({ workspaceDataDirectory } = await import(join(REPO, "dist/workspace-data.js")));
} catch {
  // Not thrown here, so that every script in this folder can load and say why it cannot run — but it is
  // fatal to the run, because the app is `dist/cli.js` (bin/kakapo.js:3) and no window opens without it.
  // Nothing is left behind either, for the same reason: a run that cannot open a window writes no mirror.
  console.error("[verify] dist/workspace-data.js is missing: no window can open without dist/, so this run"
    + " will fail at launch. Run `npm run build`.");
}
function mirrorFor(root) {
  return workspaceDataDirectory ? workspaceDataDirectory(devUserData(), root) : "";
}
function devUserData() {
  const home = homedir();
  if (process.platform === "darwin") return join(home, "Library", "Application Support", "Kakapo", "dev");
  if (process.platform === "win32") return join(process.env.APPDATA || join(home, "AppData", "Roaming"), "Kakapo", "dev");
  return join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "Kakapo", "dev");
}

// Not `removeWhenThisProcessEnds` from `scripts/lib/scratch-dir.mjs`, which this looks like: that one
// takes a single directory and calls `process.exit(130)` from its own signal handler, and a later listener
// never runs. A run here has to take Electron down before it goes, so an exit inside the first handler is
// exactly the orphaned-app bug this registry was written to fix. The exit codes differ for the same reason
// — one per signal, decided in one place at the end.
// Every teardown here is synchronous on purpose. Node cannot wait for a promise inside an `exit` handler,
// so an async one runs only as far as its first `await` — which, for a teardown written as
// `await stopApp(child)` followed by a directory removal, means the SIGTERM lands and the SIGKILL sweep and
// the removal never happen. That is exactly the orphaned-Electron-holding-the-port failure the handler was
// added to prevent, arranged by the handler itself.
// Everything a run has to put back, in one list with one signal handler over it. Two handlers in two
// places is how Ctrl-C came to delete the clone and leave the process running: any SIGINT listener removes
// Node's own exit-on-signal, so a handler that does not exit silently disables the key.
const teardowns = [];
let tearingDown = false;
export function onLeaving(what) {
  arm();
  teardowns.push(what);
  // Handed back so the ordinary finish path can retire its own entry: without that, the `exit` handler
  // sweeps and removes a second time, which is another pgrep, another SIGKILL pass and another rmSync.
  return () => { const at = teardowns.indexOf(what); if (at >= 0) teardowns.splice(at, 1); };
}
function runTeardowns() {
  for (const what of teardowns.splice(0).reverse()) { try { what(); } catch { } }
}
process.on("exit", runTeardowns);
// A signal's own exit code, not one for all three: a caller that tells SIGINT from SIGTERM by the code
// would otherwise be told 130 for both.
const SIGNAL_EXIT = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
// Installed when a run first registers something to put back, not when this module is imported: every
// script in this folder imports it, and handlers installed on import would change the signal behaviour —
// and the exit codes — of scripts that never launched anything. `runTeardowns` empties the list as it
// goes, so running it twice is harmless.
let armed = false;
function arm() {
  if (armed) return;
  armed = true;
  process.on("exit", runTeardowns);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) installSignal(signal);
}
function installSignal(signal) {
  process.on(signal, () => {
    // A second signal does not wait: a teardown that hangs would otherwise make the process unkillable,
    // because registering any listener removes Node's own exit-on-signal.
    if (tearingDown) process.exit(SIGNAL_EXIT[signal]);
    tearingDown = true;
    console.error(`\n${signal} — putting things back before leaving`);
    runTeardowns();
    process.exit(SIGNAL_EXIT[signal]);
  });
}


// A clone of this checkout whose `origin` is the real GitHub remote, so the app can fetch a pull request
// into it. Reviewing inside the operator's own checkout would write the run's comments there, because
// comments live in the reviewed repository's git directory on purpose.
//
// Two things here were learned by getting them wrong. The clone inherits whichever branch this checkout is
// on, and ⌥A and ⌥T are answers about the branch the window sits on: left on a feature branch whose remote
// is identical, they measure it against itself and report nothing, which reads as a broken chord. And the
// count a run should expect is not a number to hard-code — it is `git diff` between the merge base and the
// head, which is what the window is being asked to show, and it is right for any pull request.
export function pullRequestClone(link) {
  const match = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(link);
  if (!match) throw new Error(`not a pull request link: ${link}`);
  const [, owner, name, number] = match;
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `kakapo-verify-pr${number}-`)));
  // Registered before anything that can throw. `rmSync` with force is happy to be called on a directory
  // `drive` has already removed, so there is no handover to get wrong — an earlier version used a getter
  // that disarmed this on any read of `dir`, including a read for logging.
  // `test/scratch-dir.test.mjs` asks the benches to put their scratch directory back on a signal as well as
  // on a throw, and these scripts spend minutes waiting on a fetch, which is when somebody reaches for
  // Ctrl-C. `onLeaving` is the one place that happens.
  // An interrupt during the fetch happens before `drive` registers its own entry, so this one has to take
  // the mirror as well. Removing a directory that is already gone is a no-op, so the two may overlap.
  onLeaving(() => removeRun(dir));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe", encoding: "utf8" }).trim();
  execFileSync("git", ["clone", "--quiet", REPO, dir], { stdio: "pipe" });
  git("remote", "set-url", "origin", `https://github.com/${owner}/${name}.git`);
  // `origin/HEAD` in a clone of a local path is the source checkout's current branch, not the repository's
  // default one, so reading it here lands the clone on whatever branch this work happens to be on — which
  // is the very trap this helper exists to close. `set-head --auto` asks the remote instead, and it is the
  // first thing that touches the network, so an unreachable or private repository says so here by name
  // rather than inside a check about a keyboard.
  let branch;
  try {
    git("remote", "set-head", "origin", "--auto");
    branch = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
  } catch (error) {
    throw new Error(`could not ask github.com/${owner}/${name} which branch is its default — is it reachable? (${String(error.message).split("\n")[0]})`);
  }
  if (!branch) throw new Error(`github.com/${owner}/${name} did not name a default branch`);
  // Stand it where a reader stands: the default branch, up to date, nothing uncommitted. A clone of a local
  // checkout carries that checkout's stale default, and a stale one gives the window a review of its own,
  // which is neither the pull request nor the empty review a reader would have. Both readings of the first
  // screen were taken before this existed and neither was about the app.
  //
  // `checkout -B … origin/<branch>` rather than `checkout <branch>`: a clone of a local path only has the
  // heads that checkout had, so a repository whose default branch is not one of them — a fork, a renamed
  // default — would fail here with a bare pathspec error.
  git("fetch", "--quiet", "--no-tags", "origin", branch);
  git("checkout", "--quiet", "-B", branch, `origin/${branch}`);
  return { dir, git, owner, name, number, branch, link };
}

// How many files the window should show for that pull request, read from the same git the app reads. The
// fetch is the one `fetchPullRequest` makes (src/github-pr.ts:111), so a run that cannot reach GitHub
// fails here, by name, instead of inside a check about a keyboard.
export function pullRequestBase(clone) {
  // A way out that does not need editing a script: the operator can name the base themselves.
  if (process.env.KAKAPO_PR_BASE) {
    // A branch name, not a ref: `origin/main` and `refs/heads/main` both read naturally and both become a
    // refspec git cannot find, and the error then blames the fetch instead of the variable.
    const named = process.env.KAKAPO_PR_BASE.replace(/^refs\/heads\//, "").replace(/^origin\//, "");
    if (!named) throw new Error("KAKAPO_PR_BASE is set but empty");
    return { branch: named, named: true };
  }
  // The base is the pull request's own, not the repository's default: a pull request can target any
  // branch, and one that targets the default branch of a repository that squash-merges happens to give the
  // same answer either way — which is how asking the wrong question went unnoticed on the one link this
  // was written against. `gh` is the only thing here that knows; without it, say which guess is being used.
  let why = "it printed nothing";
  try {
    const base = execFileSync("gh", ["pr", "view", clone.link, "--json", "baseRefName", "-q", ".baseRefName"],
      { cwd: clone.dir, stdio: "pipe", encoding: "utf8" }).trim();
    if (base) return { branch: base, named: false };
  } catch (error) {
    why = String(error.message).split("\n")[0];
  }
  // Guessing is worse than stopping. A guess that happens to give a non-empty diff — a pull request against
  // a release branch in a repository that also merges into the default one — makes `expected` quietly wrong,
  // and every wait for that count then times out after three minutes with a message that blames the app.
  throw new Error(`gh could not say what ${clone.link} is based on (${why}).`
    + ` The base decides which files the window should show, so guessing it would make every count wrong:`
    + ` install gh and run \`gh auth login\`, or set KAKAPO_PR_BASE to the branch it targets.`);
}

// `baseBranch` is required: a default that called `pullRequestBase` here would put a `gh` call, and a
// silent fall back to the repository's default branch, behind an argument a caller forgot to pass.
export function pullRequestSize(clone, baseBranch) {
  if (!baseBranch) throw new Error("pullRequestSize needs the base branch — ask pullRequestBase for it");
  const prefix = `refs/kakapo/verify/${clone.number}`;
  clone.git("fetch", "--quiet", "--no-tags", "origin",
    `+refs/pull/${clone.number}/head:${prefix}/head`, `+refs/heads/${baseBranch}:${prefix}/base`);
  const mergeBase = clone.git("merge-base", `${prefix}/head`, `${prefix}/base`);
  const files = clone.git("diff", "--name-only", mergeBase, `${prefix}/head`).split("\n").filter(Boolean);
  // An empty diff means the base is wrong, and the usual way for it to be wrong is a pull request that
  // targets a branch `gh` was not available to name. Saying so here is the difference between one error and
  // three minutes of waiting followed by a control that blames the app.
  if (!files.length) {
    throw new Error(`${baseBranch} gives this pull request an empty diff — it probably targets another branch.`
      + ` Install gh so the base can be asked for, or pass the right link.`);
  }
  return { files: files.length, head: `${prefix}/head`, mergeBase, baseBranch };
}

// The whole preamble of a pull-request script in one call, because four copies of it drifted into four
// different things and one of them called a `git` that no longer existed — which `node --check` is happy
// with and nothing else was asked. It also removes the clone when the script dies before `drive` can.
// `local: true` is for a run that only needs a repository to look at: it clones this checkout and stops.
// The cheap control was asking GitHub for a pull request it then ignored, which made it unavailable in
// exactly the conditions — offline, no gh, the link gone — where the expensive run cannot be done either.
export function prSetup(argv = process.argv, { local = false } = {}) {
  const link = argv[2] || process.env.KAKAPO_PR_LINK || "https://github.com/happy-nut/kakapo/pull/197";
  if (local) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "kakapo-verify-local-")));
    onLeaving(() => removeRun(dir));
    execFileSync("git", ["clone", "--quiet", REPO, dir], { stdio: "pipe" });
    const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe", encoding: "utf8" }).trim();
    console.log(`a local clone in ${dir} (on ${git("rev-parse", "--abbrev-ref", "HEAD")})`);
    // `size` and `expected` throw rather than being null, because a local run has no pull request to have a
    // size: a caller that reaches for them has wandered out of what this mode can answer, and a null would
    // let it get one step further before saying so. This clone also keeps the branch the checkout is on,
    // which is the trap `pullRequestClone` resets away — fine here, where nothing asks ⌥A or ⌥T, and named
    // so that the next question added to a local run does not quietly inherit it.
    const refuse = (what) => { throw new Error(`a local prSetup has no ${what}: it never opened a pull request`); };
    return {
      link, clone: { dir, git }, repo: { dir },
      get size() { return refuse("size"); },
      get expected() { return refuse("expected file count"); },
    };
  }
  const clone = pullRequestClone(link);
  // Not wrapped. An empty diff, an unrelated history and an unreachable remote are different problems, and
  // one message about connectivity sent a reader after the wrong one of them.
  const base = pullRequestBase(clone);
  const size = pullRequestSize(clone, base.branch);
  size.base = base;
  console.log(`${link} in ${clone.dir} (on ${clone.branch}); base ${size.base.branch}`
    + `; git says ${size.files} changed files`);
  return { link, clone, size, expected: size.files, repo: { dir: clone.dir } };
}

// A window rebuilds its diff when the compare mode changes, and an 84,000-line diff does not do that in the
// second and a half an early draft of these scripts allowed: every mode read zero files, including the one
// that had just shown a hundred and sixty-six. Wait for the count to stop moving instead.
// The caller is handed `timedOut` and is expected to look at it: a diff that never settled has been read
// half-built, and the counts and ticked rows taken from it are not about the app.
export function diffSettler(page) {
  return async (ms = 120000) => {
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
}

export function makeRepo(prefix) {
  // realpath, not the raw mkdtemp answer. On macOS tmpdir() is /var/folders/… and /var is a symlink to
  // /private/var, so the app — which resolves the root it is given — works under the second spelling
  // while the caller holds the first. Anything that derives a path from the root (the user-data mirror
  // this run has to clean up afterwards) then builds it from the wrong one and silently reclaims nothing.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `kakapo-verify-${prefix}-`)));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe", encoding: "utf8" }).trim();
  git("init", "-qb", "main");
  git("config", "user.email", "verify@kakapo.test");
  git("config", "user.name", "kakapo verify");
  const put = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  const commit = (message) => { git("add", "-A"); git("commit", "-qm", message); return git("rev-parse", "HEAD"); };
  return { dir, git, put, commit };
}

export async function drive(name, repo, body, options = {}) {
  const { checkoutElectronPids, launchApp, portHolder, preflightPort, readyPage, stopApp, until, waitForReviewReady } = harness;

  // Takes the path rather than reading a `const` declared further down: `refuse` runs during the preflight,
  // before those declarations, and reading one there is a ReferenceError in the temporal dead zone — the
  // process then crashes instead of exiting 2, and the cleanup this very line asks for never happens.
  const refuse = (why, dir) => {
    console.error(why);
    removeRun(dir);
    process.exit(2);
  };
  const already = checkoutElectronPids();
  const mine = typeof repo === "string" ? "" : repo && repo.dir;
  if (already.length) {
    refuse(`a Kakapo from this checkout is already running (pid ${already.join(", ")}) — close it first`, mine);
  }
  if (!(await preflightPort(PORT))) {
    refuse(`the debugger port ${PORT} is taken by: ${portHolder(PORT) || "something that will not say"}`, mine);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const evidence = join(REPO, ".kakapo-verify", `${stamp}-${name}`);
  mkdirSync(evidence, { recursive: true });
  const log = (line) => { console.log(line); appendFileSync(join(evidence, "run.log"), `${line}\n`); };

  let failures = 0;
  let shots = 0;
  let controls = 0;
  const h = {
    evidence,
    sleep,
    check(ok, what, detail) {
      log(`${ok ? "ok  " : "FAIL"} ${what}${detail === undefined ? "" : ` — ${detail}`}`);
      if (!ok) failures += 1;
      return Boolean(ok);
    },
    control(ok, what, detail) {
      const passed = h.check(ok, `control: ${what}`, detail);
      if (passed) controls += 1;
      return passed;
    },
    absent(ok, what, detail) {
      if (!controls) {
        log(`FAIL ${what} — asserted an absence with no control passed in this run`);
        failures += 1;
        return false;
      }
      return h.check(ok, what, detail);
    },
    // A reading, not a verdict. It is in the transcript and in no tally: a script that records today's
    // behaviour as a passing check inflates its own green count, and one that records it as a failing check
    // turns red the day somebody fixes the thing — which is an argument for reverting the fix.
    note(what, detail) {
      log(`     NOTE ${what}${detail ? ` — ${detail}` : ""}`);
      return true;
    },
    shot: null,
    until: null,
    click: null,
  };

  process.env.KAKAPO_DEV = "1";
  // `drive` takes either a path or a `{ dir }`. The app opens whichever it is given; only the second is
  // ours to delete. A bare path is whatever the caller had — their own checkout, very possibly — and a
  // round of this review nearly taught the cleanup to remove it.
  const opened = typeof repo === "string" ? repo : repo && repo.dir;
  const owned = typeof repo === "string" ? "" : repo && repo.dir;
  const { child, log: appLog } = launchApp(opened, options.args ?? []);
  // The app outlives the launcher, so an interrupted run would leave Electron holding the debugger port and
  // the next run would refuse to start, naming pids nobody expected. Registered after the clone's entry so
  // that it runs first: the app goes down before the directory it is reading disappears.
  // Electron outlives the launcher, and one left holding the debugger port is what makes the next run
  // refuse.
  const retire = onLeaving(() => {
    try { child.kill("SIGKILL"); } catch { }
    // Read now, not snapshotted: Electron respawns its GPU and renderer helpers — after a window reload, or
    // after a pull-request navigation — and a stale list leaves those holding the debugger port, which is
    // the refusal the next run would hit. A narrower list buys nothing anyway, because the preflight above
    // refuses to start while any Kakapo from this checkout is running.
    for (const pid of checkoutElectronPids()) { try { process.kill(Number(pid), "SIGKILL"); } catch { } }
    if (repo && repo.dir) removeRun(repo.dir);
  });

  try {
    const page = await readyPage(120000);
    if (!page) { console.error(appLog().slice(-3000)); throw new Error("the app never became ready"); }

    h.until = (expression, ms = 20000) => until(page, expression, ms);
    // `nth` counts the elements that are ON THE SCREEN, not the matches in document order: a diff of 166
    // files is full of zero-height lines in files nobody has reached, and clicking the first match would
    // land on one of them. Two reviews have read this as an unguarded index; it is guarded here.
    h.click = async (selector, nth = 0) => {
      const box = await page.evaluate(`(() => {
        const all = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
        const visible = all.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const el = visible[${nth}];
        if (!el) return { matched: all.length, visible: visible.length };
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!box || box.x === undefined) {
        throw new Error(`nothing clickable at ${selector} [${nth}] — ${box.matched} matched, ${box.visible} of them on screen`);
      }
      const common = { button: "left", clickCount: 1, x: box.x, y: box.y };
      await page.send("Input.dispatchMouseEvent", { type: "mousePressed", buttons: 1, ...common });
      await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", buttons: 0, ...common });
      await sleep(120);
      return box;
    };
    h.shot = async (label) => {
      shots += 1;
      const result = await page.send("Page.captureScreenshot", { format: "png" });
      const file = join(evidence, `${String(shots).padStart(2, "0")}-${label}.png`);
      writeFileSync(file, Buffer.from(result.data, "base64"));
      log(`shot ${file}`);
      return file;
    };

    await waitForReviewReady(page);

    const locale = process.env.KAKAPO_VERIFY_LOCALE;
    if (locale) {
      await page.evaluate(`(() => { locale = ${JSON.stringify(locale)}; applyI18n(); return locale; })()`);
      await h.until(`locale === ${JSON.stringify(locale)}`);
      log(`     rendering in ${locale}`);
    }

    await body(page, h);
    page.close();
  } finally {
    // Retired AFTER the work, not before it. `stopApp` spends a second on its SIGTERM wait, and a Ctrl-C in
    // that second used to find an empty list: Electron stayed up holding the port and the directory stayed
    // on disk. Only this run's own entry goes; entries another script registered are not this one's to drop.
    await stopApp(child);
    removeRun(owned);
    retire();
  }

  if (!controls) {
    log("FAIL this run passed no h.control(...) — a run that never showed a presence cannot report an absence");
    failures += 1;
  }
  log(failures ? `\n${failures} check(s) failed — evidence in ${evidence}` : `\nall checks passed — evidence in ${evidence}`);
  process.exit(failures ? 1 : 0);
}
