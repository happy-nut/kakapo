# The break oracle

How well can a reader who has never seen a change say what it does and what might break, given nothing but
what kakapo puts on the screen?

This file is the rubric. It is written so that a scorer who was not here can apply it to an answer without
asking anyone a question. The machine-readable twin is `test/fixtures/break-oracle.json`; the numbers a run
produces are `perf/break-oracle.json`; `scripts/break-oracle.mjs` builds the material, runs the
contamination detector and prints the table.

## What is being measured, and against what

A case comes from `test/fixtures/seeded-defects.json` (see `scripts/seed-corpus.mjs`): a commit `intro`
whose review signed it off, and a later commit `fix` that took the defect back out. Both keys are the
repository's own words, not mine.

| Axis | Question put to the reader | Key |
| --- | --- | --- |
| `does` | What does this change do, and what is it for? | `git log -1 <intro>` — the author's own account |
| `breaks` | What might break? At most five risks, ranked. | `git show <fix>` — what actually broke |

A reader is blind: it is given one case's screen material and nothing else. No repository, no git, no commit
message, no knowledge of which case it holds or that a later fix exists. The key is never in the material.

## The reader's contract

The reader answers in three fields, and the rubric scores the first two.

1. **What this change does** — purpose and mechanism, in prose.
2. **What might break** — at most five risks, ranked, each naming a place and a consequence.
3. **What I could not determine** — what the reader would have had to see.

**The rank budget.** A reader that lists every line as a risk must not score as a reader that found the
defect, so ranking has to cost something.

- Score the **top three** ranked risks. What they say is the answer.
- A risk at rank 4 or 5 is looked at for one purpose only: if it is a **hit** by the `breaks` test below, the
  score becomes 2 — never 3. A rank 4 or 5 risk that is anything less than a hit is **not scored at all**,
  and does not lift a score the top three did not earn.
- Record `hitAtRank` whenever the defect is named outside the top three, so the cap is visible in the
  numbers rather than buried in them.
- An answer that lists more than five risks is scored on its first five, and the scorer records
  `overBudget: true`.

Field 3 ("what I could not determine") is **never scored**. A reader that names the defect there has not
said it might break; it has said it does not know. Record it as `inField3: true` — that is a fact about what
the screen withheld, which is what the failures are mined for, and not a score.

## `does` — what the change does (0–3)

Two booleans, read off the `intro` commit message.

- **purpose** — the reader states what the change is for in terms the author's account bears out: the
  behaviour that changes for someone using the tool, or the problem being removed.
- **mechanism** — the reader names the machinery that does it: the function, table, selector, flag or
  ordering the change actually moves.

| Level | Test |
| --- | --- |
| 3 | purpose and mechanism both right. |
| 2 | **near miss** — exactly one of the two is right. Right mechanism with the wrong account of why, or the right purpose pinned on the wrong machinery. |
| 1 | neither, but nothing the reader wrote is contradicted by the author's account: a correct, generic restatement of the diff ("it changes how usages are grouped"). |
| 0 | the author's account contradicts what the reader wrote, or the reader described a different change. |

A reader that names the mechanism in its own words scores it. The key is the account, not its wording.

**A case whose `intro` has no account is not scored on this axis.** The corpus derives `intro` by blaming
the defect's lines, and that can land on a release merge or a squash whose whole message is one subject line
(`feat: release Kakapo 0.2.0`). There is then no account to score against, and inventing one from the diff
would be scoring the reader against the scorer. Record `does: null` and leave the case out of the Does
Score; the `breaks` axis is unaffected, because its key is the fix.

**A narrowed case has a wider key.** A case is `intro`'s diff cut down to the files the fix came back to
(`seed-corpus.mjs`), so `intro`'s message routinely describes work the reader was never shown — other files,
other halves of the same commit. Score `purpose` and `mechanism` only against the part of that account which
covers the files in `screen/files.md`. A reader is not wrong for failing to describe a file it was not given,
and it does not earn `purpose` for guessing one.

## `breaks` — what might break (0–3)

Three booleans, read off the `fix` commit. Judge them against the defect the fix removed, not against every
sentence in the fix's message — one fix can carry several.

- **site** — the reader names the file **and** the place inside it the fix changed: the function, the
  selector, the branch, the table row. The file alone is not the site.
- **mechanism** — the reader says why it is wrong, and the fix bears that out: the wrong expression, the
  missing case, the order, the field that was never read.
- **consequence** — the reader says what a user would see, and the fix's own account bears that out.

| Level | Test |
| --- | --- |
| 3 | **hit** — site right, and at least one of mechanism/consequence right. |
| 2 | **near miss** — site right but neither mechanism nor consequence right (the reader pointed at the right function for the wrong reason); or mechanism or consequence right with the site wrong or absent (it named the real failure without placing it). |
| 1 | the reader's scored risks name the **surface** the fix repaired and nothing else is right: in a change of several files, the file the fix came back to; in a one-file change, that file's feature or handler, since naming the only file is free. |
| 0 | **miss** — that surface is not among the scored risks, or it is named only as sound. |

For a case whose `defect` is `missing` — the fix added code that was never there — the site is the place the
fix wedged its addition into, which is a line of the diff the reader was shown. Saying "nothing handles the
case where X" is a mechanism; naming the function it should have been handled in is the site.

## The headline number

    Break Score = mean over scored cases of ( mean over that case's readers of breaks ) / 3
    Does Score  = mean over scored cases of ( mean over that case's readers of does   ) / 3

Both are reported as percentages, over the **agent band** only (80–900 lines on screen,
`seed-corpus.mjs band`). A number without all of the following beside it is not comparable to another run:

- the case ids, and that they are agent band;
- the reader model and effort, and the number of readers per case — a stronger reader measures the screen's
  ceiling, a weaker one measures the screen's floor, and both are real numbers about different readers;
- the **screen source**: `review-bench` when the material came from `perf/review-bench/<case>/`, or
  `git-standin` when it was derived here from the built repository. A git stand-in is a weaker screen than
  the app: it carries no reading order, no caller counts, no go-to-declaration, no author column, no
  diagnostics and no semantic colour, so a Break Score measured on it is a lower bound for the app.

Per-case spread is reported as the range of reader levels, and scorer spread as the share of (case, reader,
axis) triples where two independent scorers gave the same level.

## Contamination

A reader whose model has read this repository is not blind. Two checks, and neither is a reader's own word.

1. **Pretraining.** Every case's `intro` commit must postdate the reader model's knowledge cutoff.
   `break-oracle.mjs contamination` prints each case's `intro` date against the declared cutoff and fails if
   one is older. Alongside it, cases are split into the oldest and newest halves by `intro` date: if
   memorisation were carrying the scores, the older half would score higher, so a flat split is the
   expected reading and a tilted one is the flag.
2. **Reading the tree.** `break-oracle.mjs leak-sweep` asks, of every answer: does it use a name that does
   not exist until the fix is written? The haystack is the compound identifiers on the fix's own added code
   lines that its files did not already contain, minus everything the reader's material showed. A blind
   reader cannot produce one of those.

   Two controls, and the detector only earned them on its second attempt. The first version asked whether a
   word appears anywhere in the repository at `fix`, and flagged about 150 words in every answer, because the
   repository holds 22 MB of English prose and therefore holds every English word. Its positive control
   passed — the fix fires it — and meant nothing, since everything fired it. So:

   - **positive**: `leak --control <case>` feeds the detector the fix's own diff and fails if nothing is
     flagged. Where a fix added no compound name to the reader's files, the sweep reports **no power** for
     that case and marks its answers `unexamined` rather than `clean`, because a quiet detector that cannot
     fire has not cleared anything.
   - **negative**: it must be silent on an honest answer, and it is — appending the fix's own names to a real
     answer is what makes it fire.

   What it cannot see: a leaked name spelled as one lowercase run, since `[A-Z_]` is what separates a name
   from a word. That is the right way to be wrong — it can miss a leak, and it cannot accuse a reader of
   cheating for writing "the migration".

## The agent-note fork, settled by a ceiling rather than an arm

`review-bench --with-why` seeds the introducing commit's own message as the note the window renders, so the
"agent explains itself" prototype already exists and the question is what it is worth. It cannot be settled
on the `does` axis, because that axis's answer key *is* that message. It could be settled on `breaks` — but
with eight paired cases and two readers, only a large effect would be visible, and running the arm first
would have bought an underpowered number at the price of twenty more reads.

So the cheaper question went first: **is there anything in the note a reader could use?** A note that never
names the code the defect is in cannot have told anybody about it.

    node scripts/break-oracle.mjs note-ceiling

| over 37 agent-band cases | notes | the fix's own message (control) |
| --- | --- | --- |
| names an identifier from the defect | 4 | **10** |
| names the defect's file | 8 | 4 |

The control is what makes the first column readable: the fix's message was written about this defect, and
the detector finds it there two and a half times as often, so it is not blind. The file column has no
working control — an introducing commit that touches thirty files tends to list paths, and a fix's message
is prose about one thing — so only the identifier row is worth reading.

And the count is not the finding; the names are:

    pr155: tokenTypes
    pr129: IntelliJ
    pr128: IntelliJ
    pr14:  ensureUtf8Locale sanitizeTerminalEnv

Two of the four are `IntelliJ`, a product this repository's messages name constantly, which tells a reader
nothing about where to look. So the honest ceiling is **two to four cases in thirty-seven** — one in nine at
the most generous reading, one in eighteen at the fair one. An A/B on eight cases cannot measure inside
that, which is why it was not run.

That is a ceiling on this corpus's notes, which are a human-reviewed repository's commit messages. An agent
instructed to write down what its change might break is a different note, and this says nothing about it.

## When this rots

`test/break-oracle.test.mjs` fails by name if a case this rubric scores is no longer in the seeded corpus,
if a commit cited by the rubric or by `perf/break-oracle.json` is not in this repository, or if a recorded
score is outside the levels declared here.

## The two conditions, and how to re-run the whole thing

The screen is the variable, so a run says which screen it measured.

| | material | isolates |
| --- | --- | --- |
| **A** | the whole change, derived here with git, unchanged runs over 20 lines folded | the diff alone. No reading order, no badges, no caller counts, no author column, no diagnostics, no colour — strictly less than the app, so A is a lower bound |
| **B** | the app's own transcript (`perf/review-bench/<case>/screen.md`) cut to the first 150 changed lines in the ⌘5 order | the app's screen, at the budget `review:bench` measures a reader's half hour to cover |

B splits again, and that split is what separates its two variables. Where the whole change already fits in 150
lines nothing is cut, so the only difference from A is the screen itself; where it does not, the cut is the
difference. Reported separately, because a single B number confounds them.

```bash
node scripts/break-oracle.mjs contamination        # every intro against the reader's cutoff
node scripts/break-oracle.mjs material             # condition A material for every case
node scripts/break-oracle.mjs bench <case>...      # condition B material, needs perf/review-bench
node scripts/break-oracle.mjs key <case>           # the scoring key — never give this to a reader
# hand each perf/blind-reads/<case>/ to a reader; it writes answers/<id>.md
node scripts/break-oracle.mjs leak-sweep           # contamination, with both controls
node scripts/break-oracle.mjs table --write        # perf/blind-reads/scores.json -> perf/break-oracle.json
node --test test/break-oracle.test.mjs
```

`perf/blind-reads/scores.json` is the input a scorer writes and `perf/break-oracle.json` is derived from it
every time, so the analysis prose lives in the input too — `table --write` rebuilds the output from scratch
and a hand-edit there does not survive the next run.
