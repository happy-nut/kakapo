# Measuring the reader

`kakapo` is a tool for reading somebody else's change. Until this round, 33 npm scripts measured whether
the tool works and none measured whether the reader does — so a feature could be added and nobody could
say afterwards what got better. These are the three devices that make that question answerable, what each
one owns, and the numbers they stood at when they were built.

The verb they exist to serve: an engineer who did not write the code can stand in front of a 400-line
agent-written change and, inside half an hour, say what it might break and know what they have not looked
at yet.

## The half hour is 150 lines, and that is the whole problem

Published code-review rates for defect-finding reading are 200 to 400 lines an hour. Half an hour is
therefore 100 to 200 changed lines; `scripts/review-bench.mjs` uses 150 and `--budget` moves it.

A 400-line change does not fit in that. So a reading tool cannot make the reader faster in any amount that
matters — it can only decide **which 150 lines**. A tool that decides badly is not slow. It is wrong, and
the reader walks away believing they have read a change they have read a third of.

Every miss rate below is a function of that number.

## Device one: the defects

`scripts/seed-corpus.mjs`, manifest in `test/fixtures/seeded-defects.json`, guarded by
`test/seeded-corpus.test.mjs`, built by `npm run seed:corpus`.

Nothing in the corpus is invented and nothing is stored as a patch. This repository squash-merges, so a
commit whose subject carries a pull-request number is a change that a review signed off on. A later fix
commit deleted the lines that turned out to be wrong, and blaming those lines at the fix's parent names the
commit that wrote them — whose diff is the diff a reviewer actually read and let through. Every case is
rebuilt from the history each time it is asked for.

Two kinds of defect, because they leave different traces:

- **wrong code** has text. The lines the fix removed are the needles, and a case's control is that each one
  is an added line of the diff the window will show.
- **missing code** — the guard nobody wrote — has only a place: the lines the fix wedged itself between.
  `contextOfAdditions` reads them, and the control is the same.

74 merged changes yield 55 cases, 34 of them in the band the verb cares about. The other 19 are rejected
with a reason each, and the reasons are facts about the history rather than about the script: 11 fixes
changed no code file at all, 4 only created one. `derive` refuses to report "no code" without first saying
what the fix did touch, because an empty answer there is this script failing to read a patch — which is
exactly what it was doing for the five merge commits in this history until a check named it.

## Device two: the reader's half hour

`scripts/review-bench.mjs`, run by `npm run review:bench`, writing `perf/review-bench/`.

It builds a case, launches the real app on it over the Chrome DevTools Protocol, and spends a reader's
budget in five different orders — the window's own, `⌘5`'s reading order, the alphabet, jump to the next
hunk nobody has looked at, and one hunk per file. For each it answers one question: was the defect in front
of the reader before the budget ran out.

It also writes `perf/review-bench/<case>/screen.md` — the compare pill, the changed-file list with its
badges, the reading order with each row's own reason, and the diff as the window paints it. That file is
what a reader who is not allowed the repository can be handed, which is what makes the second oracle
possible at all.

`npm run review:smoke` asks whether a reading feature still works. This asks what it costs the reader. The
first can be green while the second says the ranking is no better than the alphabet.

## Device three: what the reader looked at

`src/viewer/31-attention.js`, guarded by `test/attention-telemetry.test.mjs`.

It is off until `attentionStart()` is called. No setting, no badge, no cost — whether a reader should ever
be shown any of this is the question the numbers it produces are there to decide.

Three facts about this window decide its shape, and each one cost a wrong measurement to learn:

- The diff lays out **one file at a time**. `showOnlyFile` marks the rest `df-inactive` and their rows have
  no rectangles at all, so a policy that scrolled the container visited nothing: every run read five lines
  and stopped. The DOM can only answer "what is in the viewport right now", and the record of what has been
  seen has to outlive the file being swapped out from under it.
- The denominator cannot come from the DOM either, for the same reason. It comes from `changeSetData()`,
  the island the reading order already reads, which holds every changed line of every file including the
  ones nobody opened — the exact set that "what have I not seen" is asked about.
- Scrolled past, never reached, and never laid out are three different facts. A test fails by name if they
  are collapsed, because collapsing them is how a coverage number comes to mean nothing.

Coverage accumulates in row space, not pixels: a sample resolves the viewport to the changed rows inside it
by binary search over one cached geometry pass. Pixel intervals are meaningless across a re-render, and the
diff DOM is far too large to hand an observer per line.

## What the devices said, the first time they were run

`perf/review-bench-baseline.json` is this table. Re-run `npm run review:bench` and compare against it.

37 agent-band cases, 150 changed lines of budget, the real app driven over CDP. The number is how often
the defect was never in front of the reader before the budget ran out.

| reading order | all 37 | the 25 with more than one file | the 12 with one |
| --- | --- | --- | --- |
| alphabetical | 11% | 8% | 17% |
| ⌘5's order, 40 lines per file, round-robin | 14% | 12% | 17% |
| the window's own order | 16% | 16% | 17% |
| jump to the next hunk nobody looked at | 24% | 12% | 50% |
| ⌘5's reading order | 32% | 36% | 25% |
| alphabetical, reversed | 32% | 40% | 17% |
| one hunk per file, ⌘5's order | 32% | 16% | 67% |

Four things to read out of it, in the order they matter.

**The alphabet's win is withdrawn by its own control.** Reversing it should cost about what random costs if
the order were a principle. It costs more than ⌘5 does — 40% against 36% on the cases where an order can
differ. A one-sided gain that does not reverse is the signature of "the files that hold defects sort early
in this repository", not of "reading in this order finds more". `src/app-main.ts` beats ⌘5; the alphabet
does not. The reading-protocol study reached the same place from the other side: at a 400-line budget
nothing separates at all, not even putting the defect's file first, because over half the agent-band cases
are read to the end regardless.

**What separates ⌘5 from every other order is its refusal, not its ranking.** `readingProductionPaths()`
drops every changed test and every changed document before ranking anything, and on the three corpus cases
whose defect lives in one of those, the panel renders empty — not "ranks it last", nothing to read at all.
Adding those three cases gives every competing policy exactly three more wins and not one reversal, and at a
3,200-line budget — more than any agent-band case contains — every policy is at 0% except ⌘5, which stays at
8%. That is a miss no budget can fix.

**The loss inside a file is spending, not ordering.** `rounds` is ⌘5's own ranking, read forty lines at a
time, round-robin: 32% to 14%, and case by case it finds the defect where ⌘5 does not nine times against
two (sign test, one-sided p = 0.033, two-sided 0.065). Jumping to the next unseen hunk is the same idea
taken too far — best across files at 12%, worst inside one at 50%, because a jump spends the budget on
fragments.

**One answer the panel gives is worth having and was mostly not being given.** Before the call-hierarchy
fix, 80 of 92 ranked rows carried no reach at all and said "nothing in this project calls it"; after it, 29
of 92. The miss rate did not move with it — 24% to 26% on the same 34 cases, inside one case of noise,
with the window's own order unchanged at 18% as the control. The fix made the panel stop claiming an
absence it had not established. It did not make the reader find more, and saying so is the point of having
an oracle at all.

## What this does not measure

- **A second finding.** Every case has one needle. The satisfaction-of-search measurement had to be built
  by hand against `pr187` because the corpus cannot ask the question: marking a file viewed takes ten of
  ten hunks out of F7's reach and leaves the ⌘5 row saying exactly what it said before. 20 of the 34
  production cases put their defect in a file with more than one hunk, and 84 hunks stand behind those
  defects.
- **A reader who is not a model.** The break-score oracle reads with agents, scored against the change's
  own account. Two scorers agreed exactly 72.5% of the time and within one level always, which is the
  number to beat before a third scorer is worth hiring.
- **A defect of omission in prose.** The corpus derives cases whose defect is a changed test or a changed
  document, but only where a later fix repaired one. A README that described a default the code did not
  have is a defect this repository shipped and this corpus cannot build.
