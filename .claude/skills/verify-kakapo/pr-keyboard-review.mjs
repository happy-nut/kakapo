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

import { drive, prSetup } from "./drive.mjs";

const { link: LINK, clone, size, expected, repo } = prSetup();
const number = clone.number;

// A reading of the window that can say "no": every helper returns false when the thing is absent, and the
// only truthy answers are counts and strings a check then compares.
const shown = (sel) => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return (r.width > 0 && r.height > 0) ? 'shown' : false;
})()`;

await drive("pr-keyboard-review", repo, async (page, h) => {
  // One chord at a time, and a chord that throws is a row rather than the end of the run.
  const chord = async (label, press, confirm, verdict) => {
    try {
      await press();
      const value = await confirm();
      const ok = verdict ? verdict(value) : Boolean(value);
      const detail = typeof value === "string" ? value : (() => {
        try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
      })();
      h.check(ok, label, detail.slice(0, 160));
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
  // `n > 1` returns on whatever the window painted first, which is the checkout's own review and not this
  // pull request's. Wait for the count git named, the way the sibling scripts do.
  // Caught: a pull request that never reaches the count git named should fail the control below and let
  // the rest of the run report, not abort the body before a single row is written.
  const opened = await h.until(`(() => {
    const n = document.querySelectorAll('.d2h-file-wrapper').length;
    return n === ${expected} ? n : false;
  })()`, 180000).catch(() => 0);
  h.control(opened === expected,
    `the review opened on pull request #${number}, with the ${expected} files git counts for it`, `${opened} files`);
  // The pill is written after the wrappers, so reading it the moment the files appear can catch the
  // checkout's own framing. Wait for it to name two revisions, then keep that string: every later
  // comparison against it is only as good as this one reading.
  const refs = await h.until(`(() => {
    const text = ((document.querySelector('.compare-refs') || {}).textContent || '').replace(/\\s+/g, ' ').trim();
    return /→|↔/.test(text) ? text : false;
  })()`, 60000).catch(() => "");
  h.control(Boolean(refs), "and the compare pill names the two revisions it measures",
    String(refs || "(the pill never named two revisions)").trim());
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
    (rows) => Array.isArray(rows) && rows.length === Math.min(8, expected));
  const settled = await chord("and it settles into a reach-ranked order once the servers answer",
    async () => { },
    // "the chip is not loading" is true before the scan has begun as well as after it, and "every row
    // carries a reach" can never come true: a file no server answers for keeps `·` for good
    // (src/viewer/30-reading-order.js:309), and JSON and Markdown are exactly those files. What can come
    // true is the chip going quiet and the list then holding still.
    async () => {
      // Bounded. A server that never answers leaves the chip loading for good, and a loop with no deadline
      // turns "this wait cannot end" into "this script cannot end" — on a script that went to the trouble
      // of cleaning up after Ctrl-C.
      const deadline = Date.now() + 180000;
      let last = "";
      for (let still = 0; still < 3;) {
        if (Date.now() > deadline) return { stuck: last === "loading" ? "the scan never went quiet" : "the list never held still" };
        const now = await page.evaluate(`(() => {
          const chip = document.querySelector('.quick-open-filter');
          if (chip && chip.classList.contains('is-loading')) return 'loading';
          return JSON.stringify(${readOrder});
        })()`);
        still = (now === last && now !== "loading") ? still + 1 : 0;
        last = now;
        await new Promise((done) => setTimeout(done, 1000));
      }
      return JSON.parse(last);
    },
    (rows) => Array.isArray(rows) && rows.length === Math.min(8, expected));
  if (settled && !Array.isArray(settled)) h.note("the reading order never settled", settled.stuck);
  if (Array.isArray(early) && Array.isArray(settled)) {
    // Whether the first list differs from the settled one is a fact about how fast the servers answered,
    // not about the app: a scan that finishes before the first poll makes the two identical and the app is
    // still right. So the two readings are printed and only the settled one is asserted.
    // Not every row can carry a reach: a file no server answered for keeps `·` for good. What the ranking
    // promises is that the rows it puts first are ones it could rank.
    h.check(Boolean(settled[0]) && !settled[0].startsWith("·"),
      "the settled order is led by a row a server answered for, not by one still marked unanswered",
      `first: ${early[0]}  →  settled: ${settled.slice(0, 3).join(" | ")}`);
    // The file the pull request added most lines to, named by git rather than written into this script, so
    // the check means the same thing on any link. A reading order that opens with the biggest diff is the
    // alphabet with extra steps; this one should open with reach.
    // `--no-renames`, because a renamed file comes back as `src/{a => b}/data.json` — a string no row title
    // can contain, so the check below would pass whatever the order. A binary file reports `-` for its
    // line counts and is left out rather than counted as zero.
    const biggest = clone.git("diff", "--numstat", "--no-renames", `${size.mergeBase}`, `${size.head}`)
      .split("\n").filter(Boolean)
      .map((row) => row.split("\t"))
      .filter(([added]) => /^\d+$/.test(added))
      .map(([added, , path]) => ({ added: Number(added), path }))
      .sort((a, b) => b.added - a.added)[0];
    // A pull request with no clearly biggest file cannot answer this, and saying so is not the same as
    // passing: without the control the next line reads `biggest.path` off undefined and takes the rest of
    // the run with it.
    const topHeavy = Boolean(biggest) && biggest.added > 1000;
    // Not every pull request has a file big enough for this to mean anything, and a link that cannot answer
    // a question has not failed it. The reading is noted and the check is skipped.
    if (!topHeavy) {
      h.note("this pull request has no file far larger than the rest, so the reading order cannot be caught out on size",
        biggest ? `biggest: ${biggest.path}, +${biggest.added}` : "(no files in the diff)");
    } else {
      h.note("the pull request has one file far larger than the rest, so putting it first would be a visible mistake",
        `${biggest.path}, +${biggest.added}`);
      h.check(Boolean(settled[0]) && !settled[0].includes(biggest.path),
        "and the reading order does not open with it", `top: ${settled.slice(0, 3).join(" | ")}`);
    }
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
  // Only when both sides named something: an empty `.qp-head` or an empty title makes this a check about
  // the preview's text format rather than about the pairing it is named for.
  h.check(Boolean(pairing.row) && Boolean(pairing.head)
    && (pairing.row === pairing.head || pairing.head.endsWith(pairing.row) || pairing.row.endsWith(pairing.head)),
    "the preview beside the list is the file the list is pointing at",
    `row ${pairing.row} (active: ${pairing.active}) vs preview ${pairing.head}`);
  await h.shot("reading-order");
  await esc();

  // ── ⌘2 / ⌘1 the sidebar's two tabs ────────────────────────────────────────────────────────────────
  await chord("⌘2 shows the Changes tab, and every changed file has a row in it",
    () => page.key("2", "Digit2", 50, 4),
    () => h.until(`(() => {
      if (!(${shown("#changes-panel")})) return false;
      const rows = Array.from(document.querySelectorAll('#changes-panel .change-row'))
        .map(r => (r.dataset.file || '').trim()).filter(Boolean);
      const files = Array.from(document.querySelectorAll('.d2h-file-wrapper')).map(e => e.dataset.path);
      if (!rows.length || !files.length) return false;
      const listed = new Set(rows);
      return { rows: rows.length, distinct: listed.size, files: files.length,
        missing: files.filter(p => !listed.has(p)).length };
    })()`),
    // Compared as sets of paths, and the rows counted too: `missing === 0` alone passes on a list that
    // holds every file twice, which is the case the set was introduced to catch.
    (seen) => seen && seen.missing === 0 && seen.distinct === seen.files && seen.rows === seen.distinct);
  await h.shot("changes-tab");
  // ⌘1 is not a sidebar toggle. On a visible diff `activateFilesView` opens the file the caret is in as
  // source (src/viewer/05-keymap.js:53), so the diff's code lines correctly go off the screen — asking for
  // one straight afterwards is a check that cannot pass, and it took two runs to stop blaming the app.
  await chord("⌘1 shows the Files tab and takes the main pane to the source view",
    () => page.key("1", "Digit1", 49, 4),
    // Waiting on "the Files tab is up" returns the moment the tab switches, which is before the pane has
    // changed, and then the verdict judges a half-finished window. Wait for both, and let the timeout be
    // the thing that says ⌘1 did not take the main pane with it.
    async () => {
      try {
        return await h.until(`(${shown("#files-panel")}) && (${shown("#source-viewer")})
          ? 'files tab, source view' : false`, 40000);
      } catch {
        return await page.evaluate(`(${shown("#files-panel")}) ? 'files tab, diff still up' : 'no files tab'`);
      }
    },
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
    // Accepting either answer makes the row unable to notice ⌘2 starting to bring the reader back, which is
    // the asymmetry the comment above is about.
    (v) => v === "changes tab, still in source");
  await chord("F7 is the key that brings the reader back to the diff",
    () => page.key("F7", "F7", 118, 0),
    () => h.until(`Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
      .filter(e => e.getBoundingClientRect().height > 0).length || false`, 40000),
    (n) => n > 0);

  // F7, ⇧F7, ⌘B and ⌥F7 are asked by `pr-navigation.mjs`, which keeps the caret row beside the hunk
  // number and reads the caret hint, and so can tell a step inside a hunk from a hold at a file edge.
  // Asking them here too gave two scripts different answers about the same app, which is the shape of
  // contradiction this set already paid for once.
  //
  // F7 is still pressed, because ⌘1 took the main pane to the source view and ⌘2 does not bring it back:
  // this is the reader walking back to the diff, not a check about F7. Dropping the checks without
  // dropping the step was the other half of taking this section out, and the find below ran in the source
  // view on README.md until it came back.
  await page.key("F7", "F7", 118, 0);
  // Guarded: this is the reader walking back, not a check, and an unguarded wait here threw out of the
  // whole body and took every later chord row with it — against this file's own rule that a chord which
  // throws is a row rather than the end of the run.
  const cameBack = await h.until(`Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
    .filter(e => e.getBoundingClientRect().height > 0).length || false`, 40000).catch(() => 0);
  if (!cameBack) h.note("F7 did not bring the diff back within forty seconds", "the rows below were read from whatever was in front");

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
  // The word to search for is read off the screen rather than written in. A fixed one ("const") counts
  // whatever file the caret happens to be standing in, which is Markdown as often as TypeScript, and a
  // run that found nothing read as a broken ⌘F.
  await standInTheDiff();
  let before = "";
  const needle = await page.evaluate(`(() => {
    const line = Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
      .filter(e => e.getBoundingClientRect().height > 0)
      .map(e => e.textContent || '')
      .find(t => /[A-Za-z]{5,}/.test(t));
    // Lowercase only: page.char sends no Shift, so an uppercase word would be typed in a different case
    // than the one read off the screen, and a case-sensitive find would then count something else.
    // (No backticks in this comment: it lives inside a template literal.)
    const word = line && line.match(/[a-z]{5,}/);
    return word ? word[0] : false;
  })()`);
  if (!needle) {
    h.note("no word on the screen is long enough to search for, so ⌘F cannot be asked here",
      "the find chord is skipped rather than reported as broken");
  }
  if (needle) await chord("⌘F focuses the find field",
    () => page.key("f", "KeyF", 70, 4),
    async () => {
      try {
        return await h.until(`document.activeElement && document.activeElement.id === 'file-find-input'
          ? 'file-find-input' : false`, 15000);
      } catch {
        return await page.evaluate(`(document.activeElement && document.activeElement.id) || '(nothing with an id)'`);
      }
    },
    (v) => v === "file-find-input");
  if (needle) await chord(`and typing ${needle} into it counts the matches, which ⌘G steps through`,
    // The label says ⌘G steps, so the index before it has to differ from the index after it. Reading the
    // same count twice and checking it looks like "n / m" is a row that cannot fail for what it claims.
    async () => {
      for (const ch of needle) await page.char(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
      // The count changes with every typed character, so a reading taken the moment it first looks like
      // "n / m" is an intermediate, and comparing ⌘G's answer against it can differ for the wrong reason.
      // Wait for it to stop moving, then press.
      let last = "";
      for (let still = 0; still < 6;) {
        const now = await page.evaluate(`(document.getElementById('file-find-count') || {}).textContent || ''`);
        still = now === last ? still + 1 : 0;
        last = now;
        await new Promise((done) => setTimeout(done, 150));
      }
      before = last.trim();
      await page.key("g", "KeyG", 71, 4);
    },
    async () => {
      const after = await h.until(`(() => {
        const text = (document.getElementById('file-find-count') || {}).textContent || '';
        return /^\\s*\\d+\\s*\\/\\s*\\d+/.test(text) ? text.trim() : false;
      })()`, 20000).catch(() => "");
      return `${before} then ${after}`;
    },
    (v) => {
      const [first, second] = String(v).split(" then ");
      const total = (first.split("/")[1] || "").trim();
      return Boolean(first) && Boolean(second) && (total === "1" ? first === second : first !== second);
    });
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
  // A word nothing else in the record can be carrying. "ok" was the first try, and the composer prefills
  // the line's own path, so any pull request touching `book`, `token` or `lookup` matched whether or not
  // the typed text was saved.
  // Letters only: `page.char` is given `Key${ch.toUpperCase()}` as the physical code, which is wrong for a
  // digit (`Digit1`, not `Key1`), and a handler that reads `code` can drop the character.
  const NEEDLE = "kakapoverify" + Date.now().toString(36).replace(/[0-9]/g, (n) => "ghijklmnop"[Number(n)]);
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
      for (const ch of NEEDLE) await page.char(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
      await page.key("Enter", "Enter", 13, 4);
    },
    // The field is `text` (src/comments-file.ts:22), not `body`. Counting records alone cannot say whether
    // the one on disk is the one just written, which is the whole claim being made here.
    // Identified by what was typed, not by the store being empty beforehand: a record already in the
    // clone's git directory would otherwise fail a check about whether this comment reached disk.
    () => h.until(`window.kakapoComments.read().then(r => {
      const mine = r.records.filter(c => String(c.text || '').indexOf('${NEEDLE}') >= 0);
      return mine.length ? (mine.length + ' of ' + r.records.length + ' record(s) hold the typed text') : false;
    })`),
    (v) => /^1 of \d+ record/.test(String(v)));
  await h.shot("comment-written");

  await chord("⌘⇧/ opens the hand-off dock holding it",
    () => page.key("/", "Slash", 191, 12),
    () => h.until(`(() => {
      const n = document.querySelectorAll('#mc-merged-panel .mc-merged-card').length;
      return n ? n : false;
    })()`),
    (n) => n >= 1);
  await h.shot("hand-off");
  await esc();

  // ⌥A, ⌥U and ⌥T are asked by `pr-compare-back.mjs`, together with the question that matters — what
  // gets the pull request back once a compare chord has left it.

  // ── ⌘6 and ⌘7, which open the launcher in their own mode rather than a panel of their own ─────────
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
