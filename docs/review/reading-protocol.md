# The reading protocol

Is ⌘5 a good reading protocol? Not "is the ranking sensible" — that is an opinion — but the question a
reading study asks: **over cases whose findings are known, how often does this order fail to put the finding
in front of the reader before the reader runs out of time?**

The machine-readable twin of this file is `test/fixtures/reading-protocol.json`; `test/reading-protocol.test.mjs`
fails by name when the two disagree; `scripts/reading-protocol.mjs` runs the measurement and prints the table;
`perf/reading-protocol.json` is what a run produced.

## What is borrowed, and from where

A radiologist reading a chest film under time pressure does not look at the picture. They run a *search
pattern*: a named sequence of regions, visited in a fixed order, with an explicit terminator — the read is
not finished because nothing more catches the eye, it is finished when every region has been visited. The
pattern exists because the eye goes to what is salient, and what is salient is not what is dangerous. Two
properties of it are worth stealing exactly:

1. **The order is fixed in advance, by cost of a miss, not by salience.** Where you look first is decided
   before you see the image.
2. **There is a second pass over known blind spots** — the apices, behind the heart, below the diaphragm —
   and the strongest reason it exists is *satisfaction of search*: finding one abnormality measurably raises
   the chance of missing a second. The second pass is aimed at where the first pass stopped.

And one property of how such a reader is scored: **FROC**. A set of cases with seeded, localized findings; a
reader marks what they see; the score is the fraction of findings localized, plotted against the effort
spent. One number is one operating point; the curve is the answer.

`test/fixtures/seeded-defects.json` is the case set. Each case is a diff this repository's own review signed
off on, with the defect a later fix took back out named exactly, as text, in a file. The "reader" here is a
policy — an order over the changed files — and the effort axis is the budget: how many diff lines get read.

## The budget, and what it is a function of

A policy on its own cannot miss anything; given forever, every order reaches every line. The budget is what
makes an order a claim.

The unit is **shown diff lines (added + removed)**, the same unit `scripts/seed-corpus.mjs` bands a case by,
so a case's size and a reader's budget are in the same currency. The headline operating point is **400
lines**, because the question this round was set is a 400-line agent change read in 30 minutes. That is 13
lines a minute, which is fast for a read that is meant to find anything — the inspection rule of thumb I
carry is a few hundred lines an hour, and I did not verify a source for it here, so treat 400 as the number
this round named rather than a number anyone measured. 200 is the pessimistic twin. Both are on the curve,
which is swept from 50 to 3200 lines, so a reader who disagrees about the rate can read their own number off
it rather than argue about mine.

Within a file, the diff's own hunk order is the reading order, and a needle's cost is every shown line of
every file ordered before it, plus its own offset inside its file. **A file a policy never lists is never
read and costs nothing** — which is how ⌘5 dropping tests and prose is modelled honestly: it is a saving,
until the defect is in one of them, and then it is a miss no budget can fix.

## The regions

Nine, in order. The order is the protocol; the detection is what makes it runnable.

| # | region | what it is | detected from a diff by |
| --- | --- | --- | --- |
| 1 | `escaping-declaration` | a changed declaration whose callers are outside the change | `row.outside > 0`, the viewer's own number |
| 2 | `removal-without-replacement` | a deletion with nothing put back at the gap | `readingRemovedWithoutReplacement(path) > 0` |
| 3 | `changed-default` | a literal flipped in place: a default, a pin, a limit, a boolean | a deleted and an added line in one hunk, equal once literals are blanked |
| 4 | `interior-hunk` | a hunk inside a declaration the change did not touch | the hunk header carries git's funcname and no changed line is it |
| 5 | `new-file` | a file the change created | `status === "added"` |
| 6 | `renamed-file` | a file the change moved | `status === "renamed"` |
| 7 | `changed-test` | a test the change edited | `projectScopeOf(path) === "test"` |
| 8 | `changed-prose` | a document the change edited | `documentPath(path)` |
| 9 | `unclassified` | everything else, last on purpose rather than forgotten | nothing above fired |

Four of the nine are the viewer's own facts, read off a loaded window rather than recomputed: regions 1, 2,
7 and 8 call `readingRowFor`, `readingRemovedWithoutReplacement`, `projectScopeOf` and `documentPath` on the
page. AGENTS.md's rule is that a fact the viewer asks about has exactly one reader, and a second reader that
drifts is a defect; so the only two facts this protocol owns are the two nothing in `src/` owns — regions 3
and 4 — and those are the two the test pins.

**Why that order.** By how far a defect in the region escapes the diff. A changed declaration with outside
callers is the only region where nothing on the screen has to be wrong for something else to break (1). A
deletion with nothing put back is the only region where the defect is the absence of text, so there is no
new line to be suspicious of (2). A flipped literal is a change whose shape says nothing about its blast
radius (3). An interior hunk is a body whose contract is off-screen (4). A new file has no old side to read
against (5), a rename hides an edit inside a move (6), a changed test is a guard changed in the same breath
as the thing it guards (7), a changed document is a claim about a tree that may no longer be true (8).

**Within a region, smaller first**, so the budget buys the most region *instances visited* rather than the
most lines read. Largest-first is the other defensible choice; it is measured beside it rather than argued
about.

## The terminator

A read may be called finished only when every region instance has been visited and the review-areas pass has
run. **Running out of budget is not a terminator.** It is a finding, and the unvisited instances are what the
reader reports — which is the whole of deliverable (b) of this round's goal, "know what you have not yet
looked at". ⌘5 today has no terminator at all: the list has no notion of visited, so there is no state in
which it is done, and nothing it can tell you about what is left.

## The review areas (the second pass)

Three, visited last, on purpose:

- **`second-finding-in-a-found-file`** — every file that already holds a finding, read to its end. The first
  pass stops at the finding; a pass that stops is not a pass.
- **`hidden-by-a-viewed-mark`** — every file marked viewed. In kakapo the mark is total: `.file-viewed
  .d2h-files-diff { display: none }` hides the body and `nextUnviewedTarget` steps F7 over every hunk the
  file has left.
- **`skipped-for-budget`** — every region instance the budget did not reach, named one by one.

## How the numbers were produced, and what is not the app

`scripts/reading-protocol.mjs measure` builds every case with `scripts/seed-corpus.mjs`, builds the real
review page for it with `dist/build.js`, loads that page in jsdom with the real `dist/viewer.client.js`,
presses ⌘5, and reads the row order out of `visibleReadingRows('')` — the function that sorts by the real
`readingRowWeight`. Nothing about the ranking is restated.

Every run records the `dist/` it ran against as a hash of the six files it loads, and says `INVALID` if that
moved while it was running. It exists because it happened: another session rebuilt `dist/` nineteen seconds
before a fifty-minute run finished, so its first cases and its last were measured against different code.
The hash is in `perf/reading-protocol.json` as `build`.

The `dist/` these numbers were taken against carries another session's uncommitted change to
`src/analysis.ts` and `src/lsp.ts`: an empty call hierarchy now falls through to the name index instead of
being reported as "nothing in this project calls it". So these numbers describe the panel as it will be, not
as `main` currently builds it.

How much that change matters, measured against the same `dist/` rather than remembered: asked of 50 real
declarations in a built case, the fallthrough fires **5 times — 4 of 25 under `src/viewer/*.js`, 1 of 25
under `src/*.ts`** — always with the reason `typescript-language-server sees no caller inside its own
project`, and in all five the name index then answered with a non-empty list where the server had answered
with none. A ⌘5 row asks up to eight such questions and keeps the largest answer, so a 10% chance per
question is a better-than-even chance per row, which is the shape of the swing seen across the corpus: rows
with any reach went from 58/128 to **89/128 (45% to 70%)** between a run on the pre-change build and a run
on this one. That extra reach is heuristic reach — the name index counts textual matches, and for a common
identifier it counts hundreds where the server counts none.

Two things are not the app and are declared as such:

- **The IPC boundary.** `window.kakapoAnalysis.query` is wired straight to `ProjectAnalysis.query` in the
  same process instead of crossing to Electron's main process.
- **Electron.** jsdom lays nothing out, so this measures the order a reader is given, never the pixels.

Each case is measured **twice**, because which engine answers "who calls this" changes the ranking:

- **`lsp`** — `ProjectAnalysis` resolving the bundled typescript-language-server. The steady state.
- **`index`** — `ProjectAnalysis` with `resolveServer: () => undefined`, the heuristic name index. This is
  what the panel actually shows while a server is still cold, and what it shows forever for a language with
  no server (`src/viewer.css` among them).

The honest way to get ⌘5's real order is to read it out of the running app. That was not available to this
measurement — one debugger port, one single-instance lock, and the app belonged to another session — so a
dump of the app's own rows (`perf/reading-order-<case>.json`) is still owed, and re-scoring against it is a
re-run of `report`, not new code.

## What was measured

54 of the corpus's 55 cases, 34 of them in the agent band (80–900 shown lines, median 370). `pr133` — 4,775
lines across 14 files — exhausted a 4 GB heap in jsdom and is the one case missing.

### The policy table, at the goal's own operating point

Budget 400 shown lines, 34 agent-band cases, 23 of them with more than one changed file.

| policy | miss | 95% CI | missed | miss (multi-file) | needle miss | median lines to the finding |
| --- | --- | --- | --- | --- | --- | --- |
| kakapo5 (lsp) | 9% | 3–23% | 3/34 | 9% (2/23) | 20% | 64 |
| kakapo5 (index) | 6% | 2–19% | 2/34 | 4% (1/23) | 17% | 80 |
| git | 3% | 1–15% | 1/34 | 0% (0/23) | 8% | 62 |
| alphabetical | 3% | 1–15% | 1/34 | 0% (0/23) | 7% | 38 |
| alphabetical (reversed) | 9% | 3–23% | 3/34 | 9% (2/23) | 18% | 99 |
| kakapo5 / lines (lsp) | 9% | 3–23% | 3/34 | 9% (2/23) | 19% | 81 |
| largest-hunk-first | 6% | 2–19% | 2/34 | 4% (1/23) | 12% | 64 |
| smallest-file-first | 6% | 2–19% | 2/34 | 4% (1/23) | 11% | 57 |
| protocol | 6% | 2–19% | 2/34 | 4% (1/23) | 12% | 57 |
| protocol (largest first) | 6% | 2–19% | 2/34 | 4% (1/23) | 17% | 80 |
| **random order (200 shuffles)** | **6%** | 2–19% | 1.9/34 | 4% (0.9/23) | – | 82 |
| floor (needle file first) | 3% | 1–15% | 1/34 | 0% (0/23) | 6% | 24 |
| ceiling (needle file last) | 12% | 5–27% | 4/34 | 13% (3/23) | 19% | 99 |

Against budget, agent band:

| policy | 50 | 100 | 200 | 300 | 400 | 600 |
| --- | --- | --- | --- | --- | --- | --- |
| kakapo5 (lsp) | 56% | 41% | 21% | 15% | 9% | 0% |
| kakapo5 (index) | 62% | 44% | 21% | 15% | 6% | 0% |
| git | 53% | 35% | 15% | 6% | 3% | 0% |
| alphabetical | 44% | 24% | 9% | 3% | 3% | 0% |
| alphabetical (reversed) | 62% | 47% | 26% | 24% | 9% | 0% |
| kakapo5 / lines (lsp) | 62% | 41% | 21% | 12% | 9% | 0% |
| largest-hunk-first | 56% | 38% | 18% | 15% | 6% | 0% |
| smallest-file-first | 50% | 29% | 9% | 9% | 6% | 0% |
| protocol | 50% | 29% | 12% | 9% | 6% | 0% |
| **random order** | 55% | 36% | 15% | 12% | 6% | 0% |
| floor | 32% | 15% | 3% | 3% | 3% | 0% |
| ceiling | 68% | 47% | 24% | 21% | 12% | 0% |

### What that says

**⌘5's order is indistinguishable from shuffling the files.** At every budget it sits on the random row or
just above it: 56/55, 41/36, 21/15, 15/12, 9/6.

**At which budget, if any, do the orders separate?** Two tests, and only one of them can answer that. The
sign test on *cost* — which order got the reader to the finding for fewer lines — does not move with the
budget at all, because a cost is a property of an order alone: alphabetical is 11 cheaper to 4 dearer
(p = 0.12), smallest-file-first 9 to 9 (p = 1.00), the protocol 7 to 8 (p = 1.00), at every budget. What
moves is the *hit* test, over the cases where the budget fell between the two orders:

| against ⌘5 (lsp) | hits ⌘5 missed / the reverse, at 150 | p | at 400 | p |
| --- | --- | --- | --- | --- |
| alphabetical | 6 / 0 | **0.031** | 2 / 0 | 0.50 |
| smallest-file-first | 7 / 1 | 0.070 | 1 / 0 | 1.00 |
| protocol | 5 / 1 | 0.22 | 1 / 0 | 1.00 |
| git | 5 / 1 | 0.22 | 2 / 0 | 0.50 |
| alphabetical (reversed) | 2 / 3 | 1.00 | 0 / 0 | 1.00 |
| floor (needle file first) | 8 / 0 | **0.008** | 2 / 0 | 0.50 |

So: **at a 150-line budget the orders separate, and at 400 nothing does — not even the floor.** At 400 over
half the cases are read to the end whatever the order, so there is almost nothing left for an order to
decide; the whole evidence is two discordant pairs.

**And the one result that clears p < 0.05 at 150 is the one my control says not to believe.** Alphabetical
beats ⌘5 6 to 0. If that were an ordering effect it would be antisymmetric: reversing the comparison should
lose by a comparable margin. Reverse-alphabetical against ⌘5 is 2 to 3, p = 1.00 — indistinguishable. A
one-sided gain that does not reverse is the signature of "the files that hold defects happen to sort early",
not of "reading in this order finds more". In this repository the file that holds the most defects is
`src/app-main.ts`. The policy that is not confounded and still trends is smallest-file-first, at p = 0.070.

The same test does separate the floor from ⌘5 on cost, 14 to 0, p < 0.001, so it has the power to see a
real difference and did not see one between any two real orders.

**Alphabetical's apparent win is a naming artifact.** The file this repository puts defects in most often is
`src/app-main.ts`, which sorts near the top of `src/`. Reverse-alphabetical, the same policy with the
comparison flipped, is *worse* than random by almost exactly the margin alphabetical is better: 47% against
36% at 100 lines. Any claim built on "sort by name beats ⌘5" is a claim about this repository's filenames.

**⌘5's signal is real; its ranking still cannot spend it.** Across the 32 multi-file cases, the file holding
the defect sits at 0.30 in a ranking by reach, where 0.50 is no information. Ranked by size it sits at 0.51 —
size says nothing about which file holds the defect. So reach *does* know something. It loses anyway, because
rank is not what costs a reader anything: lines are. `readingRowWeight` is `outside * 100 + (guard ? 0 : 10)
+ min(9, removed)` and has no term for what a row costs to read, so the three rows it puts above the right
one are worth the same to it whether they are 40 lines or 400.

Dividing the weight by the row's line count does not fix it, which was the obvious first guess: that policy
is 1 case cheaper and 6 dearer than ⌘5 (p = 0.13), trending *worse*. Reach-per-line over-rewards a one-line
change to a widely-called declaration, and this corpus is full of those.

**The protocol's nine regions buy nothing the budget can see.** `protocol` and `smallest-file-first` score
within one case of each other at every budget, and the reason is that they *are* the same order in 14 of the
23 multi-file agent cases: the region grouping rarely overrides the size tie-break. A nine-region
search pattern that scores like "read the smallest changed file first" has to earn its place on something
other than the miss rate, and it does: it is the only policy here that can say when a read is finished and
what was not read.

**The honest size of the whole question, and why.** At 400 lines the entire range between the best possible
order and the worst is 3% to 12%. At 100 lines it is 15% to 47%. The reason is in the corpus, not in the
policies: **18 of the 34 agent-band cases are 400 shown lines or fewer**, so at the budget this round named,
over half of them are read to the end whatever order they are read in, and no order can change a case it
does not have to truncate. At 200 lines, 15 of 34 still fit. Ordering is worth at most nine points at the
operating point this round named and about thirty at a third of it, and every number in the table carries a
95% interval several times wider than the gaps being compared. A corpus able to settle a difference of the
size being argued about would need roughly 35 discordant pairs. At a 200-line budget, ⌘5 against the protocol
produced seven: five the protocol caught and ⌘5 did not, two the other way. Seven is the whole of the
evidence, which is about a fifth of what would settle it, so the corpus needs roughly five times the
agent-band cases before an ordering claim is worth making.

### Where the findings are, by region

| region | files in it | of those, files holding a finding | share |
| --- | --- | --- | --- |
| escaping-declaration | 106 | 55 | 52% |
| removal-without-replacement | 31 | 16 | 52% |
| changed-default | 22 | 10 | 45% |
| interior-hunk | 115 | 47 | 41% |
| new-file | 32 | 24 | 75% |
| renamed-file | 0 | 0 | – |
| changed-test | 0 | 0 | – |
| changed-prose | 0 | 0 | – |
| unclassified | 1 | 0 | 0% |

The a-priori order is not contradicted by the densities, but it is not confirmed either: `new-file` is the
densest region at 75% and sits fifth, and the four regions above it sit within eleven points of each other.
Three regions have no instance in this corpus at all, which is the next section. Reordering the protocol to
match these densities would be fitting it to the same 34 cases it is scored on, so the order stays as it was
reasoned and the densities stay as what the next corpus has to confirm or refute.

### Satisfaction of search

kakapo has exactly one mechanism that marks a region dealt with, and it is file-granular and total. The
measurement is a presence before an absence, in the same window with the same key:

| case | file | hunks | finding in hunk | F7 reaches, no mark | F7 reaches, after the mark | ⌘5 row unchanged |
| --- | --- | --- | --- | --- | --- | --- |
| pr187 | `src/viewer.css` | 10 | 2 and 6 | **10** | **0** | yes |

A reader who finds the defect in hunk 2 and ticks the file viewed — which is what the control is for — loses
hunks 3 to 10, including the second finding in hunk 6, from both the screen and the keyboard. The exposure
across the band: **20 of 34 agent-band cases put a finding in a file that has more than one hunk, and 84
hunks sit behind a finding in those files.**

The second half of the measurement is the one that decides what to build: **⌘5's row for that file does not
move, does not change its reach number and does not change its sentence.** The list that tells a reader what
to read next has no idea the file has been dealt with, and nothing in the window brings a reader back to the
rest of a file they marked.

## What the three other tools afford

Driven, not read about. The GitHub column is the *same change*: pull request #180 in this repository, which
is the commit the corpus case `pr196` replays — 30 files, +1,489 −51. Gerrit and Graphite cannot be shown
the same diff, so Gerrit is change 659185 on gerrit-review.googlesource.com, the nearest shape available
(9 files, 335 lines), and Graphite's review surface is behind authentication and was not reachable.

| | kakapo ⌘5 | GitHub | Gerrit | Graphite |
| --- | --- | --- | --- | --- |
| order | by `readingRowWeight`, ties by path | alphabetical by path, always | commit message, then alphabetical | the stack: one change at a time, bottom up |
| cost of a row shown with it | no | `+n −m` per file header | `+n −m` **and a proportional size bar** | not reachable |
| marks a region dealt with | per-file viewed tick (hides the body, F7 steps over) | per-file **Viewed** tick (signed-in only) | per-file **review flag**, keyboard `r` | not documented |
| the panel knows about the mark | **no** | yes — "Viewed files" filter hides them | yes — the row dims and `]` skips it | – |
| position in the sequence | no | no | **"File 5 of 10" in the chrome** | – |
| steps changes | `F7` / `⇧F7`, by change block | `n` / `p` by file | `n` / `p` by chunk, `j`/`k` by line, `Shift+n`/`p` by thread | – |
| folds | context, per hunk | context per hunk; whole files collapsible | context, **labelled with its size** ("+16 common lines") | – |
| changed line → its callers | `⌘B` / `⌥F7`, in place, language-server answer | 3 clicks, leaves the review, answers "in this file" | nothing; clicking a token anchors the line | – |

The two things kakapo has that none of them do are navigation from a changed line in place, and a ranking at
all. The two things Gerrit has that kakapo does not are the cost of each region on the index, and a position
in the sequence — which is a terminator a reader can see.

What alphabetical costs, on the one change all three were asked about: PR #180's 30 files total 1,540 shown
lines, of which 630 are `src/`, 510 are `test/` and 400 are skills, prose and scripts. GitHub's order puts
every one of those 400 first, so **a reviewer with a 400-line budget reads 400 lines and reaches no `src/`
file at all** — `src/analysis.ts` starts at line 401. That is the sharpest argument for ranking anything,
and it is an argument the corpus cannot make, because its cases are narrowed to `src|scripts|bin`.

## The wide corpus, and what is still out of reach

`scripts/seed-corpus.mjs --wide` shows the introducing commit's whole diff instead of narrowing it to the
files the fix came back to, which puts the tests and documents back on the screen. Measured on the agent
band with `node scripts/reading-protocol.mjs measure --wide true --band agent`, into
`perf/reading-protocol-wide.json`.

It closes half the gap and the other half stays open, so both halves are worth naming.

**What it now answers: what ⌘5 saves by refusing.** In the narrow corpus `droppedByReadingOrder` was empty
in all 54 cases — the panel never had a chance to refuse anything. Wide, it refuses roughly a third of the
changed files, and those files are lines every other policy in the table has to spend.

**What it still cannot answer: what ⌘5 risks by refusing.** The needles are unchanged. They are derived from
the fix's own deleted lines, filtered by `^(src|scripts|bin)/.*\.(ts|js|cts|mjs|css)$`, so **no case in
either corpus can have its finding inside a file ⌘5 refuses to list.** Widening the diff widened the
denominator, not the numerator. Regions 7 and 8 therefore still sit in the protocol on reasoning rather than
on measured density, and so does `renamed-file`.

What would close it is a change to which fixes the corpus accepts, not to how wide it builds them: let a fix
that repairs a `test/` file or a `.md` claim derive a case the same way. This repository's own history has
them — AGENTS.md's "the READMEs are where it gets forgotten" is exactly a defect that lived in prose and was
signed off — and until one is in the case set, "⌘5 hides the file your defect is in" is a sentence nobody
here has measured.

## What to build, and what it is worth

Not a better ranking. The corpus says ordering is worth at most nine points at the budget this round named,
that ⌘5 already sits on the random row, that no policy measured here separates from it at p < 0.05, and that
the one policy that does better carries no signal at all — it just reads cheap files first. A ranking
rebuild is a change whose effect this corpus could not confirm even if it worked.

The thing to build is the terminator, because it is the half of the goal nothing in the window answers today
and the one place the measurement found a 100% effect. ⌘5 has no notion of a row being dealt with. Marking a
file viewed hides its whole body and takes every remaining hunk of it out of F7 — 10 of 10 measured on
`pr187`, with 84 hunks sitting behind a finding across the band — and the panel's row for that file does not
move, does not change its number and does not change its sentence.

So: give the reading order a visited state, and make a row that has been visited say so and sink; make the
panel's summary say how many rows and how many lines are left rather than how many rows there are; and put
the review-areas pass behind it, so a file with a finding in it comes back to the top of the list instead of
disappearing from the screen. That is the whole of "know what you have not yet looked at", and the right
place to measure it is the second finding, not the first.

On the miss rate the claim is deliberately small: **9% to 6%, and I do not believe the corpus can tell those
apart.** The reason to build it is the other number — 10 of 10 hunks removed from the reader's search by one
mark, with no indication anywhere in the window — and the measurement that would show it working is a
second-finding corpus, which does not exist yet.
