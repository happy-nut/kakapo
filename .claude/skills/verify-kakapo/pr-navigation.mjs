#!/usr/bin/env node
// F7, ⌘B and ⌥F7 on a real pull request, with the two questions kept apart.
//
// The keyboard walk reported F7 standing still three times in six presses, but every one of those presses
// followed a return from the source view, and `stepToChange` has a branch for exactly that case
// (src/viewer/05-keymap.js:337). So this walks F7 twice: once in a window that has never shown the source
// view, which is the control, and once right after coming back from it. A stall in the first is F7; a stall
// only in the second is the price of the return trip, and worth knowing either way.
//
// ⌘B and ⌥F7 went unmeasured in that walk because ⌘B jumps to the source view and the next step tried to
// click a diff line that was no longer on the screen. Here each chord gets the caret put back first, and
// "it answered" means a popup with rows or a jump to a file we were not already in — not merely that
// `sourceOpenPath()` is non-empty, which is true all day once anything has been opened.
//
//   node .claude/skills/verify-kakapo/pr-navigation.mjs [pull-request-link]

import { cssValue, drive, prSetup } from "./drive.mjs";

const { link: LINK, clone, expected, repo } = prSetup();
const number = clone.number;

// F7 steps each edit, not each @@ (README.md: "each edit, including deleted lines, not each @@"), so a
// hunk number alone cannot tell "moved to the next change inside this hunk" from "did not move". The row
// the caret stands on is marked .diff-active-row by focusDiffRow (src/viewer/02-diff-nav.js:42).
const caretAt = `(() => {
  const i = hunkIndexAtCaret();
  const where = (i === null || i === undefined || i < 0) ? '(no hunk)' : ((hunkPathAt(i) || '(no path)') + '#' + i);
  const row = document.querySelector('.diff-active-row');
  if (!row) return where + '@(no row)';
  // The row's own index, not a scan of every row in the document: this runs every 150 ms for up to six
  // seconds per press, and on an 84,000-line diff those scans take the main thread that F7's own handler
  // and the rendering need — which can turn a slow but correct press into a reading of "held".
  const at = typeof row.rowIndex === 'number' && row.rowIndex >= 0
    ? row.rowIndex
    : Array.prototype.indexOf.call(row.parentNode ? row.parentNode.children : [], row);
  return where + '@row' + at;
})()`;
const visibleLines = `Array.from(document.querySelectorAll('.d2h-code-line-ctn'))
  .filter(e => e.getBoundingClientRect().height > 0).length`;

await drive("pr-navigation", repo, async (page, h) => {
  const waitForDiff = () => h.until(`${visibleLines} || false`, 60000);
  // A press that would leave the file does not move: it arms `pendingFileBoundary` and says so in the caret
  // hint (src/viewer/02-diff-nav.js:482), and the next press crosses — which is what IntelliJ does and what
  // `diff.lastHunk` promises in both locales. A walk that only reads the caret sees four of eight presses
  // "stand still" and calls a feature a defect, which is what the first draft of this file did.
  // showCaretHint builds an .mc-caret-hint beside the caret, and falls back to a toast in #mc-toasts when
  // there is no row to anchor to (src/viewer/07-comments.js:39). Backticks cannot appear inside this
  // template literal, which is why the citation is spelled out here rather than quoted in the expression.
  const hint = `(() => {
    const els = Array.from(document.querySelectorAll('.mc-caret-hint, #mc-toasts *'));
    const shown = els.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    return shown.map(e => e.textContent.replace(/\\s+/g, ' ').trim()).filter(Boolean).join(' / ');
  })()`;
  const step = async (mods) => {
    const before = await page.evaluate(caretAt);
    await page.key("F7", "F7", 118, mods);
    const deadline = Date.now() + 6000;
    // The hint is sampled on every poll and the last non-empty one kept, because it takes itself off the
    // screen after two to eight seconds depending on its length (`caretHintLifetime`). Reading it once the
    // six seconds are up finds nothing for a short hint, and a correct file-edge hold then reads as a
    // press that held and said nothing.
    let seen = "";
    for (;;) {
      const now = await page.evaluate(caretAt);
      if (now !== before) return { to: now, moved: true, hint: "" };
      const said = await page.evaluate(hint);
      if (said) seen = said;
      if (Date.now() > deadline) return { to: now, moved: false, hint: seen };
      await new Promise((done) => setTimeout(done, 150));
    }
  };
  // A hold on the last press has nothing after it to show that it crossed, and neither forgiving it nor
  // failing it is an answer. Press once more and find out: the ambiguity is the probe's to resolve.
  const walk = async (n, mods = 0) => {
    const stops = [];
    for (let i = 0; i < n; i += 1) stops.push(await step(mods));
    if (stops.length && !stops[stops.length - 1].moved) {
      // Asked only to find out whether the hold before it was an armed file edge. At the last change in the
      // review there is nothing to cross to, so this press is allowed to hold as well and is not judged.
      stops.push({ ...(await step(mods)), diagnostic: true });
    }
    return stops;
  };
  const show = (stops) => stops.map((s) => s.moved ? s.to
    : `${s.to} (held at the file edge${s.hint ? `, saying "${s.hint}"` : " with nothing said"})`).join(" → ");
  // A held press is right only when the reader was told why AND the press after it leaves the file: a hold
  // in the middle of a file is the defect, and a hint alone does not rule that out. `wrong` names both.
  // `(no hunk)@rowN` carries no `#`, so splitting on it made every such stop its own "file" and a hold
  // followed by a move inside the same non-hunk region read as crossing a file edge.
  const fileOf = (stop) => {
    const text = String(stop.to);
    return text.includes("#") ? text.split("#")[0] : "(not in a hunk)";
  };
  const wrongHolds = (stops) => stops.filter((s, i) => {
    if (s.diagnostic || s.moved) return false;
    if (!s.hint) return true;                       // held and said nothing
    const after = stops[i + 1];
    if (!after) return true;                        // nothing after it, so it was never shown to cross
    // A diagnostic press is the one `walk` adds to resolve a trailing hold. If it holds too, the walk has
    // reached the last change in the review and there is nothing left to cross to.
    if (!after.moved) return !after.diagnostic;
    if (fileOf(after) === fileOf(s)) return true;   // crossed nothing
    return false;
  });
  const heldSilently = (stops) => wrongHolds(stops).length;

  // `n > 1` returns on the checkout's own review, which is painted before the pull request's arrives.
  // Caught, like the same wait in its siblings: a pull request that never reaches the count git named
  // should fail the control below, not abort the body before a single row is written.
  const files = await h.until(`(() => {
    const n = document.querySelectorAll('.d2h-file-wrapper').length;
    return n === ${expected} ? n : false;
  })()`, 180000).catch(() => 0);
  h.control(files === expected,
    `the review opened on pull request #${number}, with the ${expected} files git counts for it`, `${files} files`);
  // The window comes up in the source view on README.md, not on the diff (`pr-first-screen.mjs` measures
  // that against a plain launch), so the diff has to be brought up before any of this can be asked. ⌘2 only
  // moves the sidebar; clicking a row in the Changes list is what puts the diff in front.
  await page.key("2", "Digit2", 50, 4);
  await h.until(`(() => {
    const el = document.querySelector('#changes-panel');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (r.width > 0 && r.height > 0) && document.querySelectorAll('#changes-panel .change-row').length;
  })()`, 40000);
  await h.click("#changes-panel .change-row", 0);
  await waitForDiff();
  await h.click(".d2h-code-line-ctn", 0);

  // ── control: F7 in a window that has never shown the source view ──────────────────────────────────
  const clean = await walk(8);
  h.control(clean.some((s) => s.moved), "F7 moves at all, so a press that does not is worth reporting", show(clean));
  h.check(heldSilently(clean) === 0,
    "every F7 either reaches a new change or holds at a file edge, saying so and then crossing",
    `${clean.filter((s) => !s.moved).length} of ${clean.length} presses held — ${show(clean)}`);
  // The diagnostic press is not judged by `wrongHolds`, so it is not counted here either: leaving it in the
  // denominator moved the threshold depending on whether the walk happened to end on a hold.
  const asked = clean.filter((s) => !s.diagnostic);
  h.check(asked.filter((s) => s.moved).length >= asked.length / 2,
    "and the holds are the file edges rather than most of the walk",
    `${asked.filter((s) => s.moved).length} of ${asked.length} presses moved`);
  await h.shot("f7-in-a-clean-window");

  const backwards = await walk(4, 8);
  h.check(heldSilently(backwards) === 0 && backwards.some((s) => s.moved),
    "⇧F7 walks back the same way, holding at an edge only with the same hint", show(backwards));

  // ── the return trip: ⌘1 to the source view, F7 back, then F7 again ────────────────────────────────
  await page.key("1", "Digit1", 49, 4);
  await h.until(`(() => {
    const el = document.querySelector('#source-viewer');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (r.width > 0 && r.height > 0) ? 'source' : false;
  })()`, 40000);
  const returned = await step(0);
  await waitForDiff();
  const afterReturn = await walk(4);
  h.check(heldSilently(afterReturn) === 0 && afterReturn.some((s) => s.moved),
    "and F7 keeps walking after it has been used to come back from the source view",
    `came back to ${returned.to}; then ${show(afterReturn)}`);
  await h.shot("f7-after-the-return-trip");

  // ── ⌘B and ⌥F7, each with the caret put back on a diff line first ─────────────────────────────────
  // A changed TypeScript file is where a reader asks these, and the Changes list is how they get to one.
  const target = await page.evaluate(`(() => {
    const paths = Array.from(document.querySelectorAll('.d2h-file-wrapper')).map(e => e.dataset.path);
    return paths.find(p => /^src\\/.*\\.ts$/.test(p)) || '';
  })()`);
  h.control(Boolean(target), "the pull request changed a TypeScript file under src/", target || "(none)");

  const openInDiff = async () => {
    await page.key("2", "Digit2", 50, 4);
    await h.until(`(() => {
      const el = document.querySelector('#changes-panel');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return (r.width > 0 && r.height > 0) ? 'shown' : false;
    })()`, 20000);
    // Equality on the row's own path. A substring matched `docs/src/app.ts` for `src/app.ts` and then the
    // wait for the target's lines timed out, which read as ⌘B and ⌥F7 finding nothing.
    // Clicked by its own selector, not by a number: `findIndex` counts every row in document order and
    // `h.click` counts the ones on the screen, so on a folded or virtualised list of 166 the two numbers
    // are different and the click lands on another file.
    // Escaped: a path with a quote or a bracket in it makes a malformed selector, `querySelectorAll` throws
    // a SyntaxError, and `askChord` reports ⌘B and ⌥F7 as not answering.
    const rowSelector = `#changes-panel .change-row[data-file="${cssValue(target)}"]`;
    const found = await page.evaluate(`document.querySelectorAll(${JSON.stringify(rowSelector)}).length`);
    if (!found) throw new Error(`${target} has no row in the Changes list`);
    await h.click(rowSelector);
    await h.until(`(() => {
      const n = Array.from(document.querySelectorAll('.d2h-file-wrapper[data-path="${cssValue(target)}"] .d2h-code-line-ctn'))
        .filter(e => e.getBoundingClientRect().height > 0).length;
      return n ? n : false;
    })()`, 40000);
  };

  // A click lands where the line's centre is, which is a different word on every line, so try a few lines
  // and say which one answered rather than reporting the first silence as an absence.
  const askChord = async (label, press, answered, tries = 6) => {
    let outcome = null;
    let note = `nothing on ${tries} different lines`;
    for (let i = 0; i < tries && !outcome; i += 1) {
      const line = 4 + i * 3;
      try {
        await openInDiff();
        const before = await page.evaluate(`typeof sourceOpenPath === 'function' ? (sourceOpenPath() || '') : ''`);
        await h.click(`.d2h-file-wrapper[data-path="${cssValue(target)}"] .d2h-code-line-ctn`, line);
        await press();
        const got = await answered(before);
        if (got) { outcome = got; note = `${got} — on line ${line} of the ones on the screen`; }
      } catch (error) {
        note = `threw on line ${line}: ${String(error.message).replace(/\s+/g, " ").slice(0, 120)}`;
      }
      await page.key("Escape", "Escape", 27, 0);
    }
    h.check(Boolean(outcome), `${label} answers on a name in ${target}`, note);
    return outcome;
  };

  await askChord("⌘B",
    () => page.key("b", "KeyB", 66, 4),
    async (before) => {
      // "It jumped" has to mean a file we were not already in: `sourceOpenPath()` keeps answering with
      // whatever was opened last, so a chord that did nothing reads as a success against a bare non-empty
      // check — which is how an earlier run recorded ⌘B in a TypeScript file as "jumped to README.md".
      const was = JSON.stringify(before);
      const deadline = Date.now() + 25000;
      for (;;) {
        const got = await page.evaluate(`(() => {
          const peek = document.getElementById('semantic-peek');
          if (peek && !peek.classList.contains('hidden')) {
            const n = document.querySelectorAll('#semantic-peek-results .semantic-peek-item').length;
            return n ? ('the usages popup, ' + n + ' rows') : false;
          }
          const now = typeof sourceOpenPath === 'function' ? (sourceOpenPath() || '') : '';
          return (now && now !== ${was}) ? ('a jump to ' + now) : false;
        })()`);
        if (got) return got;
        if (Date.now() > deadline) return null;
        await new Promise((done) => setTimeout(done, 300));
      }
    });
  await h.shot("cmd-b-on-the-pull-request");
  await page.key("Escape", "Escape", 27, 0);

  await askChord("⌥F7",
    () => page.key("F7", "F7", 118, 1),
    async () => {
      const deadline = Date.now() + 30000;
      for (;;) {
        const got = await page.evaluate(`(() => {
          const rows = document.querySelectorAll('.usage-result');
          const shown = Array.from(rows).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
          return shown.length ? ('the usages view, ' + shown.length + ' rows') : false;
        })()`);
        if (got) return got;
        if (Date.now() > deadline) return null;
        await new Promise((done) => setTimeout(done, 300));
      }
    });
  await h.shot("alt-f7-on-the-pull-request");
}, { args: ["--pull-request", LINK] });
