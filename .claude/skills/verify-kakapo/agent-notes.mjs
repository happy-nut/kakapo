#!/usr/bin/env node
// The agent's own side of the review: a "Why" note anchored to a line, an answer under a
// reviewer's question, and the reading order the notes ask for. Seeded through the file the
// thread header tells an agent to append to, never through the UI.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { drive, makeRepo } from "./drive.mjs";

const repo = makeRepo("agent-notes");
repo.put("package.json", JSON.stringify({ name: "demo", private: true }));
repo.put("src/util.ts", [
  "export function formatBytesForDisplay(bytes: number): string {",
  "  return `${bytes}B`;",
  "}",
  "",
].join("\n"));
repo.put("src/render.ts", [
  "import { formatBytesForDisplay } from './util';",
  "",
  "export function renderRow(size: number): string {",
  "  return formatBytesForDisplay(size);",
  "}",
  "",
  "export function renderNote(size: number): string {",
  "  return formatBytesForDisplay(size);",
  "}",
  "",
].join("\n"));
repo.commit("initial");
repo.put("src/render.ts", [
  "import { formatBytesForDisplay } from './util';",
  "",
  "export function renderRow(size: number, suffix: string): string {",
  "  return formatBytesForDisplay(size) + suffix;",
  "}",
  "",
  "export function renderNote(size: number): string {",
  "  return formatBytesForDisplay(size) + ' note';",
  "}",
  "",
].join("\n"));

const thread = join(repo.dir, ".git", "kakapo", "comments.jsonl");
mkdirSync(join(repo.dir, ".git", "kakapo"), { recursive: true });
const records = [
  {
    id: 1, by: "agent", kind: "note", group: 1, role: "key",
    title: "Why the suffix moved to the caller",
    path: "src/render.ts", line: 8, side: "new",
    anchor: "  return formatBytesForDisplay(size) + ' note';",
    text: "Two callers wanted a different suffix, and `util.ts` was the only reader that knew about units."
      + "\n\n```mermaid\nflowchart LR\n  renderRow --> formatBytesForDisplay\n  renderNote --> formatBytesForDisplay\n```",
  },
  {
    id: 2, path: "src/render.ts", line: 4, side: "new",
    anchor: "  return formatBytesForDisplay(size) + suffix;",
    text: "Why is this one still hard-coded?",
  },
  { id: 3, re: 2, by: "agent", text: "Because nothing calls `renderNote` with another suffix yet." },
];
writeFileSync(thread, [
  "# kakapo review thread — one JSON object per line, oldest first.",
  ...records.map((r) => JSON.stringify(r)),
].join("\n") + "\n");

const card = `(() => {
  const why = document.querySelector('.mc-card.mc-ai:not(.mc-reply-card)');
  const answer = document.querySelector('.mc-card.mc-ai.mc-reply-card');
  const kind = (el) => el ? (el.querySelector('.mc-kind-text') || {}).textContent : null;
  return {
    whyKind: kind(why),
    role: why ? (why.querySelector('.mc-role') || {}).textContent : null,
    title: why ? (why.querySelector('.mc-ai-title') || {}).textContent : null,
    pathChips: why ? why.querySelectorAll('.mc-path-code').length : 0,
    diagram: why ? why.querySelectorAll('.explain-mermaid svg').length : 0,
    answerKind: kind(answer),
  };
})()`;

await drive("agent-notes", repo, async (page, h) => {
  await h.until(`document.querySelectorAll('.d2h-file-wrapper').length > 0`, 30000);
  const seen = await h.until(`document.querySelectorAll('.mc-card.mc-ai').length >= 2`, 30000);
  h.control(Boolean(seen), "the two agent records in comments.jsonl arrive as cards in the diff");
  h.control(await page.evaluate(`document.querySelectorAll('.mc-card.mc-ai').length`) === 2,
    "one standalone note and one reply, and nothing else");

  await h.until(`document.querySelectorAll('.explain-mermaid svg').length > 0`, 20000);
  const got = await page.evaluate(card);
  h.check(got.whyKind && got.whyKind.trim().length > 0,
    `a standalone agent note is labelled "${String(got.whyKind).trim()}" — the card that says why`, JSON.stringify(got.whyKind));
  h.check(Boolean(got.role), `role:"key" puts a "${String(got.role).trim()}" badge on it`, String(got.role));
  h.check(got.title === "Why the suffix moved to the caller", "and the title is the card's headline", String(got.title));
  h.check(got.pathChips > 0, "a bare file name in the prose becomes a chip that opens the file", got.pathChips + " chip(s)");
  h.check(got.diagram > 0, "a ```mermaid block in the note is drawn as a diagram", got.diagram + " drawn");
  h.check(got.answerKind && got.answerKind.trim().length > 0,
    `a record with "re" is labelled "${String(got.answerKind).trim()}" under the comment it answers`, JSON.stringify(got.answerKind));
  await h.shot("1-why-card-and-answer");

  // "group" is the reading order the notes ask for: the grouped note is first however the diff is sorted.
  const order = await page.evaluate(`sortedNavComments().map((c) => [c.seq, c.group])`);
  h.check(order[0][0] === 1 && order[0][1] === 1,
    "a note with a group is walked first even though it sits four lines below the ungrouped comment",
    JSON.stringify(order));

  // The standalone note is knowledge: kakapo moves it to the repository-wide file when it writes back.
  const before = existsSync(join(repo.dir, ".git", "kakapo", "knowledge.jsonl"));
  h.check(before === false, "nothing was seeded into the shared knowledge file");
  await page.evaluate(`saveThread()`);
  // h.until evaluates a string in the page; this file is on disk, so it is waited for from here.
  const sharedFile = join(repo.dir, ".git", "kakapo", "knowledge.jsonl");
  const deadline = Date.now() + 15000;
  while (!existsSync(sharedFile) && Date.now() < deadline) await h.sleep(250);
  const shared = existsSync(sharedFile) ? readFileSync(sharedFile, "utf8") : "";
  h.check(shared.includes("Why the suffix moved"),
    "on the next write the note lands in knowledge.jsonl, which every worktree of this repo shares");
  h.check(!shared.includes("still hard-coded"),
    "while the review conversation stays in this worktree's comments.jsonl");
  await h.shot("2-after-the-write");
});
