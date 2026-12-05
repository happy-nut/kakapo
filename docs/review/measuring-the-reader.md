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
