#!/usr/bin/env node
// What one viewed tick costs a reader, photographed in the real window.
//
// `scripts/reading-protocol.mjs satisfaction` measures this in jsdom over 21 cases and finds the reader's
// F7 reach falling from 107 stops to 5 while the ⌘5 row for the marked file says exactly what it said
// before. jsdom lays nothing out, so it cannot show that the body really goes off the screen, and it is a
// stubbed main process, so it cannot show the mark surviving the user's own click on the checkbox rather
// than a call to `setFileViewed`. This does both, and leaves the two screenshots side by side.
import { drive, makeRepo } from "./drive.mjs";

const repo = makeRepo("viewed-mark");
repo.put("package.json", JSON.stringify({ name: "demo", private: true }));

// Four changes far enough apart to be four hunks, in a file big enough that the gaps are folded.
// 40 lines, because the CLI shows 12 lines of context on each side and two changes 14 apart are one hunk
// with the gap folded into it — which is how the first run of this script reported "F7 reaches 1 hunk".
const gap = (from) => Array.from({ length: 40 }, (_, at) => `  // ${from + at}`).join("\n");
const palette = (values) => [
  "export function palette(): string[] {",
  `  const first = '${values[0]}';`,
  gap(10),
  `  const second = '${values[1]}';`,
  gap(40),
  `  const third = '${values[2]}';`,
  gap(70),
  `  const fourth = '${values[3]}';`,
  "  return [first, second, third, fourth];",
  "}",
  "",
].join("\n");

repo.put("src/palette.ts", palette(["red", "green", "blue", "grey"]));
repo.put("src/other.ts", "export const other = 1;\n");
repo.commit("initial");

repo.put("src/palette.ts", palette(["crimson", "emerald", "azure", "slate"]));
repo.put("src/other.ts", "export const other = 2;\n");

const SUBJECT = "src/palette.ts";

// The reader's own walk: F7 until the whole change has been stepped, recording which hunk of the subject
// file the caret landed in each time. `hunkIndexAtCaret()` is the viewer's own answer to "which hunk is the
// caret in" — reading a class name instead reported one stop for a ten-hunk file once, and would have made
// the measurement a probe bug rather than a measurement.
const walk = async (page, presses) => {
  const stops = new Set();
  for (let at = 0; at < presses; at += 1) {
    await page.key("F7", "F7", 118, 0);
    const where = await page.evaluate(`(function () {
      const index = hunkIndexAtCaret();
      if (!Number.isFinite(index) || index < 0) return null;
      return { path: hunkPathAt(index), hunk: index };
    })()`);
    if (where && where.path === SUBJECT) stops.add(where.hunk);
  }
  return [...stops].sort((a, b) => a - b);
};

const readingRow = `(function () {
  const row = Array.from(document.querySelectorAll('#quick-open-results .reading-result'))
    .find((node) => (node.getAttribute('title') || '').split(':')[0] === ${JSON.stringify(SUBJECT)});
  return row ? row.textContent.replace(/\\s+/g, ' ').trim() : null;
})()`;

await drive("viewed-mark", repo, async (page, h) => {
  await h.until(`document.querySelectorAll('.d2h-file-wrapper').length === 2`, 30000);
  const presses = await page.evaluate(`document.querySelectorAll('.d2h-diff-tbody tr').length + 8`);

  // Presence first. If F7 reaches nothing here, everything below is a measurement of nothing — which is
  // exactly the row the jsdom run had to drop from its own total.
  const before = await walk(page, presses);
  h.control(before.length >= 3,
    `F7 reaches ${before.length} hunks of the file before anything is marked`, JSON.stringify(before));

  await page.key("5", "Digit5", 53, 4);
  await h.until(`!document.getElementById('quick-open').classList.contains('hidden') && quickMode === 'reading'`, 20000);
  await h.until(`readingBusy === false`, 60000);
  const rowBefore = await page.evaluate(readingRow);
  h.control(typeof rowBefore === "string" && rowBefore.length > 0,
    "and ⌘5 ranks the file, so there is a row that could have changed", JSON.stringify(rowBefore));
  await h.shot("1-the-reading-order");

  await page.key("Escape", "Escape", 27, 0);
  await h.until(`document.getElementById('quick-open').classList.contains('hidden')`);
  // The panel covers the diff, so the body is photographed with it shut. One shot per feature: the panel
  // is one, what the mark does to the code is the other, and that one needs a before and an after.
  await h.shot("2-the-body-before-the-mark");

  // The user's path: the checkbox on the Changes row, clicked. `setFileViewed` is what that click calls, so
  // calling it would prove the function and not the control.
  await page.key("2", "Digit2", 50, 4);
  await h.until(`!document.getElementById('changes-panel').classList.contains('hidden')`, 10000);
  const box = `#changes-panel .change-row[data-file="${SUBJECT}"] .viewed-box`;
  await h.until(`!!document.querySelector('${box}')`, 10000);
  await h.click(box);
  const marked = await h.until(`document.querySelector('.d2h-file-wrapper[data-path="${SUBJECT}"]')
    .classList.contains('file-viewed')`, 10000);
  h.check(Boolean(marked), "one click on the checkbox marks the file viewed");

  // And the exception the jsdom measurement never saw: `.file-viewed.mc-active-diff` in `src/viewer.css`
  // keeps the body painted while the file is the one the reader is standing in, so the mark does not yank
  // the code out from under their own caret. Measured here before stepping away, because it is the more
  // forgiving half of the behaviour and it is real.
  const whileActive = await page.evaluate(`(function () {
    const wrapper = document.querySelector('.d2h-file-wrapper[data-path="${SUBJECT}"]');
    const rows = wrapper.querySelectorAll('.d2h-diff-tbody tr');
    let painted = 0;
    for (const row of rows) if (row.getClientRects().length) painted += 1;
    return { active: wrapper.classList.contains('mc-active-diff'), rows: rows.length, painted };
  })()`);
  h.check(!whileActive.active || whileActive.painted > 0,
    "while it is the file the reader is in, the body stays on the screen", JSON.stringify(whileActive));

  // Step away, which is when the mark takes effect.
  await h.click(`#changes-panel .change-row[data-file="src/other.ts"]`);
  await h.until(`!document.querySelector('.d2h-file-wrapper[data-path="${SUBJECT}"]').classList.contains('mc-active-diff')`, 10000);

  const hidden = await page.evaluate(`(function () {
    const rows = document.querySelectorAll('.d2h-file-wrapper[data-path="${SUBJECT}"] .d2h-diff-tbody tr');
    let painted = 0;
    for (const row of rows) if (row.getClientRects().length) painted += 1;
    return { rows: rows.length, painted };
  })()`);
  h.check(hidden.rows > 0 && hidden.painted === 0,
    `and once the reader is elsewhere it takes all ${hidden.rows} of its rows off the screen`,
    JSON.stringify(hidden));

  const after = await walk(page, presses);
  h.check(after.length < before.length,
    `F7 now reaches ${after.length} of those ${before.length} hunks`, JSON.stringify(after));

  await page.key("5", "Digit5", 53, 4);
  await h.until(`!document.getElementById('quick-open').classList.contains('hidden') && quickMode === 'reading'`, 20000);
  await h.until(`readingBusy === false`, 60000);
  const rowAfter = await page.evaluate(readingRow);
  h.check(rowAfter === rowBefore,
    "and the ⌘5 row for the file it just hid says exactly what it said before",
    JSON.stringify({ rowBefore, rowAfter }));
  await page.key("Escape", "Escape", 27, 0);
  await h.until(`document.getElementById('quick-open').classList.contains('hidden')`);
  await h.shot("3-the-body-after-the-mark");
});
