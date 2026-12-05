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

Three things bit this harness hard enough to be worth writing down, because each one produced a number that
looked like a finding:

- **A rebuild under a run.** Another session rebuilt `dist/` nineteen seconds before a fifty-minute run
  finished, so its first cases and its last were measured against different code. Every run now records the
  `dist/` it ran against and says `INVALID` if that moves.
- **A crash that was not what it said.** Eighteen of thirty-four wide cases died with a V8 footer, which
  reads like a heap limit and was not: `01-core.js:498` calls `setupLazyDiff()` at top level, the chain
  reaches `paintDiffSemanticTokens`, and that reads `sourceByPath` — a `let` declared 289 lines further
  down the same slice. A temporal dead zone, so the page throws at load and every slice after `01-core`
  never runs. It needs `lazy` on and `lazyLoad` off, which `buildDiffReview` accepts and the shipped app
  never passes (`src/review-workspace.ts:41` passes `lazyLoad: true`, which materializes bodies in a
  promise after the bundle has finished). `test/viewer-slices.test.mjs:69` cannot see it: `declaration.index
  <= index` skips same-slice reads by construction. The harness forces `lazy: false`, which leaves the
  reading order untouched because ⌘5 is built from the change-set island rather than from what is painted.
- **The failures were not a random half.** Every crash was over `shouldLazyRender`'s threshold (60 files or
  4,000 hunk lines) and every success under it, so the sixteen that survived were the small ones. A sample
  selected by size is not a sample, and the first wide numbers were withheld until the other eighteen ran.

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

37 agent-band cases, every one of them, against `dist/` `2fab7f20b122aa8c`, with the build guard confirming
that hash did not move under the run. **Scored against the app's own ⌘5 rows**, not against this script's
offline ranking: `perf/reading-order-<case>.json` exists for all 37, `report` substitutes each one and
prints every case where the two differ.

### Has the offline reader drifted from the window's?

**34 of 37 orders are identical.** Of the 25 cases with more than one file — the only ones that can
disagree — 22 agree exactly. The three that differ are near-ties on the heuristic caller count, where the
name index counts textual matches and the count depends on exactly which files the index holds:

| case | the app | this script | effect on the score at 150 |
| --- | --- | --- | --- |
| `pr196` | `src/analysis.ts` out=405, `src/diff.ts` 132, `16-semantic-peek.js` 125 | 418, 125, 131 | cost 19 → 19, hit either way |
| `pr171` | `src/server-cache.ts` out=22 first | out=0, so `src/app-main.ts` first | cost 3 → 2, hit either way |
| `pr160` | `src/app-main.ts` out=199, second | out=228, first | cost 27 → 1, hit either way |

**No disagreement changes a hit or a miss.** The ranking this script computes is the ranking the window
shows, and where it is not, it is by a handful of textual matches on a tie.

### The policy table, on the narrowed corpus

Budget 150 shown lines, which is where published review rates put half an hour. 37 agent-band cases, 25 of
them with more than one changed file.

**Read this one second.** Every case here has already been narrowed to `src`, `scripts` and `bin`, which is
the filtering ⌘5 does for itself, handed to every competing policy for free. "The wide corpus, and what the
narrow one was doing to the table" below is the same 37 changes shown as they were introduced, and it is
the frame an agent's change actually arrives in.

| policy | miss | 95% CI | missed | miss (multi-file) | needle miss | median lines to the finding | never listed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| kakapo5 (lsp) | 41% | 26–57% | 15/37 | 48% (12/25) | 53% | 64 | **3** |
| kakapo5 (index) | 35% | 22–51% | 13/37 | 40% (10/25) | 52% | 80 | **3** |
| git | 22% | 11–37% | 8/37 | 24% (6/25) | 32% | 57 | 0 |
| alphabetical | 16% | 8–31% | 6/37 | 16% (4/25) | 27% | 37 | 0 |
| alphabetical (reversed) | 35% | 22–51% | 13/37 | 44% (11/25) | 48% | 87 | 0 |
| kakapo5 / lines (lsp) | 38% | 24–54% | 14/37 | 44% (11/25) | 55% | 65 | 3 |
| largest-hunk-first | 30% | 17–46% | 11/37 | 36% (9/25) | 42% | 62 | 0 |
| smallest-file-first | 16% | 8–31% | 6/37 | 16% (4/25) | 33% | 48 | 0 |
| **protocol** | 22% | 11–37% | 8/37 | 24% (6/25) | 39% | 43 | 0 |
| protocol (largest first) | 30% | 17–46% | 11/37 | 36% (9/25) | 43% | 66 | 0 |
| **random order (200 shuffles)** | 24% | 13–40% | 9.0/37 | 28% (7.0/25) | – | 81 | 0 |
| floor (needle file first) | 11% | 4–25% | 4/37 | 8% (2/25) | 25% | 24 | 0 |
| ceiling (needle file last) | 32% | 20–49% | 12/37 | 40% (10/25) | 53% | 83 | 0 |

Against budget — and this is the shape that matters:

| policy | 50 | 100 | 200 | 400 | 600 | 1600 | 3200 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| kakapo5 (lsp) | 59% | 46% | 27% | 16% | **8%** | **8%** | **8%** |
| kakapo5 (index) | 65% | 49% | 27% | 14% | 8% | 8% | 8% |
| git | 51% | 32% | 14% | 3% | 0% | 0% | 0% |
| alphabetical | 43% | 22% | 8% | 3% | 0% | 0% | 0% |
| alphabetical (reversed) | 59% | 43% | 24% | 8% | 0% | 0% | 0% |
| smallest-file-first | 49% | 27% | 8% | 5% | 0% | 0% | 0% |
| protocol | 49% | 27% | 11% | 5% | 0% | 0% | 0% |
| random order | 53% | 33% | 14% | 5% | 0% | 0% | 0% |
| floor | 32% | 14% | 3% | 3% | 0% | 0% | 0% |
| ceiling | 65% | 43% | 22% | 11% | 0% | 0% | 0% |

**Every policy reaches 0% by 600 lines except ⌘5, which flatlines at 8% forever.** That floor is three
cases, and the next section is what they are.

### What that says

**⌘5's order is otherwise indistinguishable from shuffling the files.** At 50, 100 and 200 lines it sits on
or just above the random row: 59/53, 46/33, 27/14. Dividing its weight by what a row costs to read does not
help — that policy is 1 case cheaper and 6 dearer (p = 0.13).

**⌘5's signal is real; its ranking cannot spend it.** The file holding the defect sits at 0.30 in a ranking
by reach, where 0.50 is no information; ranked by size it sits at 0.51, so size knows nothing. Reach does
know something. It loses anyway, because rank is not what costs a reader anything — lines are, and
`readingRowWeight` has no term for them.

**One of its three terms was dead on the narrow corpus.** `outside * 100 + (guard ? 0 : 10) + min(9,
removed)`: the guard term asks whether a changed test names this file, and the narrowing removed the changed
tests before the panel could see them. On 92 narrow agent rows it was set **0 times**, so it added a
constant 10 to every row and ordered nothing. With `outside * 100` dominating a `removed` capped at 9, what
was actually measured is "sort by escaping callers, then by path".

**The protocol's nine regions buy nothing as a ranking.** `protocol` and `smallest-file-first` are the same
order in 14 of 23 multi-file cases and score within one case of each other. A nine-region search pattern
that scores like "read the smallest changed file first" has to earn its place on something else, and it
does: it is the only policy here that can say when a read is finished and what was not read.

### The three cases ⌘5 cannot rank at all

`scripts/seed-corpus.mjs` derives cases whose defect is in a file ⌘5 refuses to list. Three are in the
agent band: `pr192`, `pr23`, `pr6` — changes of 103 to 132 lines whose findings sit in `test/*.test.mjs`.

**⌘5 renders an empty panel on all three.** Not "ranks the defect's file last": `readingProductionPaths()`
filters every file out, 0 rows, and the panel says there is nothing to read. Alphabetical reaches the
finding in 4, 4 and 84 lines; the protocol in 11, 4 and 92. ⌘5 reaches it at no budget, ever.

And those three are the whole of ⌘5's measurable disadvantage. Paired at 150 lines, each policy gains
**exactly three** discordant pairs when they are added, and none in the reverse direction:

| against ⌘5 (lsp), hits it missed / the reverse | 34 cases | 37 cases | p at 37 |
| --- | --- | --- | --- |
| alphabetical | 6 / 0 | 9 / 0 | **0.004** |
| smallest-file-first | 7 / 1 | 10 / 1 | **0.012** |
| protocol | 5 / 1 | 8 / 1 | **0.039** |
| git | 5 / 1 | 8 / 1 | **0.039** |
| alphabetical (reversed) | 2 / 3 | 5 / 3 | 0.727 |
| floor (needle file first) | 8 / 0 | 11 / 0 | **0.001** |

6→9, 7→10, 5→8, 2→5. **Everything that separates ⌘5 from any other order on this corpus is its refusal to
list a changed test, not its ranking.** Remove those three and nothing reaches p < 0.05 again. Keep them and
four policies do, two of which — smallest-file-first and the protocol — are not open to the naming confound
that still sits on alphabetical, whose reverse is still indistinguishable from ⌘5 at 5 to 3, p = 0.727.

At a 400-line budget even this does not reach significance (best 5 / 0, p = 0.063): over half the cases are
read to the end whatever happens, and three structural misses cannot show through that. **The budget has to
be smaller than the change before any of this is visible.**

### Where the findings are, by region

| region | files in it | of those, files holding a finding | share |
| --- | --- | --- | --- |
| escaping-declaration | 64 | 37 | 58% |
| removal-without-replacement | 21 | 13 | 62% |
| changed-default | 18 | 8 | 44% |
| interior-hunk | 70 | 27 | 39% |
| new-file | 26 | 22 | 85% |
| changed-test | 6 | 4 | **67%** |
| changed-prose | 2 | 0 | 0% |
| renamed-file | 0 | 0 | – |
| unclassified | 1 | 0 | 0% |

`changed-test` now has instances, and two thirds of them hold a finding — a higher share than three of the
four regions ranked above it. It is region 7 of 9 in the protocol, which the evidence does not support and
which I am not refitting on the same 37 cases it is scored on. The next corpus decides it.

### Satisfaction of search

kakapo has exactly one mechanism that marks a region dealt with, and it is file-granular and total. The
measurement is a presence before an absence, in the same window with the same key:

| case | file | hunks | finding in hunk | F7 reaches, no mark | after the mark | ⌘5 row unchanged |
| --- | --- | --- | --- | --- | --- | --- |
| `pr187` | src/viewer.css | 10 | 2, 6 | **10** | **0** | yes |
| `pr183` | src/commands.ts | 2 | 7 | **2** | **0** | yes |
| `pr178` | src/viewer.css | 5 | 3 | **5** | **1** | yes |
| `pr177` | src/i18n.ts | 6 | 0, 3 | **6** | **0** | yes |
| `pr177` | src/viewer/17-find-usages.js | 2 | 16 | **2** | **0** | yes |
| `pr174` | src/app-main.ts | 9 | 0, 4 | **9** | **0** | yes |
| `pr171` | src/app-main.ts | 4 | 0, 1 | **4** | **0** | yes |
| `pr163` | src/analysis-index.ts | 2 | 0 | **2** | **1** | yes |
| `pr160` | src/lsp.ts | 3 | 9, 10 | **3** | **0** | yes |
| `pr155` | src/lsp.ts | 4 | 2, 3 | **4** | **0** | yes |
| `pr153` | src/viewer/07-comments.js | 3 | 1 | **3** | **1** | yes |
| `pr130` | src/viewer.css | 13 | 11 | **13** | **0** | yes |
| `pr126` | src/app-main.ts | 9 | 1, 8 | **9** | **0** | yes |
| `pr25` | src/shell-pages.ts | 2 | 0 | **2** | **1** | yes |
| `pr23` | test/views.test.mjs | 6 | 0 | **6** | **1** | yes |
| `pr18` | src/viewer/04-source-tree.js | 2 | 8 | **2** | **0** | yes |
| `pr15` | src/app-main.ts | 6 | 4 | **6** | **0** | yes |
| `pr15` | src/render.ts | 6 | 12 | **6** | **0** | yes |
| `pr5` | src/app-main.ts | 8 | 6 | **8** | **0** | yes |
| `pr5` | src/render.ts | 5 | 8 | **5** | **0** | yes |

A hunk number is the hunk's position in the whole diff, not in its file, which is why a two-hunk file can
hold the finding at 16. The counts are of hunks **in that file**. The paths are each case's own revision and
not this tree's — the one in pr25 has since gone — which is why they are not written as citations.

**107 stops before the mark, 5 after**, over the 20 rows where F7 reached anything at all. The twenty-first,
`pr184`'s `src/lsp.ts`, reached nothing even unmarked, so it measures nothing and is left out of the total
rather than counted as a drop from zero to zero — a presence has to be shown before an absence means
anything. In all 21 the file's body is hidden and **the ⌘5 row is unchanged**: same rank, same reach number,
same sentence.

A reader who finds the defect in one of those hunks and ticks the file viewed — which is what the control is
for — loses the rest of the file from both the screen and the keyboard, the second finding among them. The
exposure across the band: **21 of 37 agent-band cases put a finding in a file that has more than one hunk,
and 89 hunks sit behind a finding in those files.**

**Driven in the real window, with one refinement jsdom could not show.**
`.claude/skills/verify-kakapo/viewed-mark.mjs` builds a four-hunk file, walks it with F7, ticks the
checkbox the user ticks, and walks it again: 4 hunks reached before, **0 after**, all 166 rows off the
screen, and the ⌘5 row byte-identical. The refinement is that while the marked file is still the one the
reader is standing in, its body stays painted — `.d2h-file-wrapper.file-viewed.mc-active-diff` in
`src/viewer.css` keeps it — so the mark does not pull the code out from under their own caret. It takes
effect when they step away, which is also when they stop being able to find it.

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

## The wide corpus, and what the narrow one was doing to the table

`scripts/seed-corpus.mjs --wide` shows the introducing commit's whole diff instead of narrowing it to the
files the fix came back to, which puts the tests and documents back on the screen. Measured on the agent
band with `node scripts/reading-protocol.mjs measure --wide true --band agent`, into
`perf/reading-protocol-wide.json`, and reported with `report --wide true`, which folds in the window's own
⌘5 rows from that run.

**The narrow table is the pre-filtered condition, and it was flattering every competitor.** Narrowing a
case to `^(src|scripts|bin)/` is `readingProductionPaths()` performed by the corpus builder and handed to
every policy for free. The table above measures orders after the thing being measured has already been
applied to all of them.

Same 37 cases, built whole, 150 lines of budget:

| policy | miss | 95% CI | needle miss | median lines to needle | never listed |
| --- | --- | --- | --- | --- | --- |
| kakapo5 (lsp) | **62%** | 46–76% | 72% | 250 | **3** |
| kakapo5 (index) | 68% | 51–80% | 80% | 447 | 3 |
| alphabetical | 70% | 54–83% | 80% | 385 | 0 |
| kakapo5 / lines (lsp) | 70% | 54–83% | 79% | 360 | 3 |
| protocol (largest first) | 70% | 54–83% | 76% | 420 | 0 |
| git | 73% | 57–85% | 80% | 403 | 0 |
| **protocol** | 73% | 57–85% | 78% | 412 | 0 |
| smallest-file-first | 76% | 60–87% | 82% | 538 | 0 |
| random order (200 shuffles) | 77% | 60–87% | – | 1049 | 0 |
| largest-hunk-first | 78% | 63–89% | 85% | 712 | 0 |
| alphabetical (reversed) | 84% | 69–92% | 92% | 1158 | 0 |
| floor (needle file first) | 11% | 4–25% | 25% | 24 | 0 |
| ceiling (needle file last) | 92% | 79–97% | 97% | 2263 | 0 |

The ordering between ⌘5 and the alphabet flips — and then the pairing says neither of them is ahead:

| against kakapo5 (lsp), 37 cases | cheaper | dearer | tie | p |
| --- | --- | --- | --- | --- |
| alphabetical | 17 | 17 | 3 | 1.000 |
| git | 15 | 19 | 3 | 0.608 |
| protocol | 15 | 19 | 3 | 0.608 |
| smallest-file-first | 16 | 20 | 1 | 0.618 |
| largest-hunk-first | 14 | 21 | 2 | 0.311 |
| kakapo5 / lines (lsp) | 4 | 24 | 9 | **0.000** |
| alphabetical (reversed) | 5 | 30 | 2 | **0.000** |
| floor (needle file first) | 32 | 0 | 5 | **0.000** |

**So the verdict is not "⌘5 wins on whole changes". It is "on a whole change no order separates from any
other".** The narrow table's clean win for the alphabet is an artifact of the narrowing; the wide table's
8-point lead for ⌘5 is inside the noise of 37 cases. The only orders that separate are the two that are
deliberately worse and the oracle that is deliberately better. What a reader spends the budget *on* still
separates — `npm run review:bench` finds one hunk per file beating the alphabet 7 to 1, one-sided p = 0.035
— and that is not an order.

**What the wide build did answer: what ⌘5 saves by refusing.** In the narrow corpus `droppedByReadingOrder`
was empty in all 54 cases — the panel never had a chance to refuse anything. Wide, 34 of 37 cases have at
least one refused file, 471 in all, and those are lines every other policy has to spend. That saving is the
8 points above, and 8 points over 37 cases is not a result.

**What it costs is sharper than what it buys.** Three agent-band cases — `pr192`, `pr23`, `pr6` — hide
their finding inside a file ⌘5 refuses to list, so the panel renders empty and no budget reaches it. The
narrow corpus shows the same three, because a case whose whole diff is refused needs no wide build.

**What is still out of reach.** The needles come from the fix's own deleted lines, and the `REFUSED` scope
in `scripts/seed-corpus.mjs` admits a fix that repairs a `test/` or `.md` file only where the `CODE` scope
finds nothing, so three such cases exist and no more. Regions 7 and 8 and `renamed-file` therefore still sit
in the protocol on reasoning rather than on measured density. Widening that scope, not widening the diff, is
what would close it.

**How this table was nearly wrong.** The first wide run put ⌘5 at 41% and every competitor significantly
behind it. `foldInAppOrders` took the corpus as an argument and `report` did not pass it, so each wide case
was scored against the window's rows for the **narrow** build of the same case: ⌘5 read something close to
the narrowing while everyone else walked 34 files. The tell was that ⌘5's row came out byte-identical in
both tables — 41%, 15/37, median 64 — across case sets of 25 and 36 multi-file cases. It now reads the
corpus off the numbers file, which records it, and `test/reading-protocol.test.mjs` holds that.

## What to build, and what it is worth

Not a better ranking, and both corpora say so from opposite directions. Narrowed, ⌘5 sits on the random row
and the policies that beat it carry no signal at all — they read cheap files first. Whole, ⌘5 is the best
non-oracle row by 8 points and is still indistinguishable from the alphabet, from git's order and from the
nine-region protocol, paired case by case. A ranking rebuild is a change whose effect neither corpus could
confirm even if it worked. What does separate, measured by driving the real window rather than counting
lines, is spending the budget across the ranked files instead of down it.

The thing to build is the terminator, because it is the half of the goal nothing in the window answers today
and the one place the measurement found a 100% effect. ⌘5 has no notion of a row being dealt with. Marking a
file viewed hides its whole body and takes every remaining hunk of it out of F7 — 107 stops down to 5 over
twenty measured files, with 89 hunks sitting behind a finding across the band — and the panel's row does not
move, does not change its number and does not change its sentence.

So: give the reading order a visited state, and make a row that has been visited say so and sink; make the
panel's summary say how many rows and how many lines are left rather than how many rows there are; and put
the review-areas pass behind it, so a file with a finding in it comes back to the top of the list instead of
disappearing from the screen. That is the whole of "know what you have not yet looked at", and the right
place to measure it is the second finding, not the first.

On the miss rate the claim is deliberately small: **9% to 6%, and I do not believe the corpus can tell those
apart.** The reason to build it is the other number — 107 hunks down to 5 removed from the reader's search by one
mark, with no indication anywhere in the window — and the measurement that would show it working is a
second-finding corpus, which does not exist yet.
