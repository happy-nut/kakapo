# The five this round did not decide

Five questions came out of measuring the reader, and none of them is a measurement. Each one has to be
answered before a device can be pointed at it, which is the opposite order from everything else in
`docs/review`. So this file names them, puts beside each one what the round *did* measure that bears on it,
says what either answer costs, and says why no number here settles it.

Nothing in this file is a recommendation. `docs/review/what-to-build.md` is where the recommendations are,
and every one of them survives any answer to these five.

Each number below is cited from the document that owns it, so it rots when that document does rather than
drifting here on its own.

## 1. Does kakapo review code, or an agent's change?

**What bears on it.** This is not a framing question, it is the question that decides which measurement is
real. The same 37 cases, scored by the same device, answer differently depending on it. Narrowed to the
files a later fix came back to — a human's "show me the production code" — the alphabet beats the reading
order at a 150-line budget, 16% against 41%. Shown as the introducing commit actually was, which is what an
agent hands over and averages 34 files, that ordering flips and then collapses into noise: ⌘5 62% against
the alphabet's 70% in both instruments, and paired case by case the two tie exactly at 17 and 17. The narrowing was handing every competing policy the filtering ⌘5 performs for itself, and then
reporting that the filtering bought nothing; shown whole, what the filtering buys is 8 points that 37 cases
cannot tell from zero. Which frame is real decides whether that is a finding or a non-finding.

The second thing that bears on it is material. `scripts/review-bench.mjs --with-why` seeds the introducing
commit's own message as the note the window renders, because an agent's change arrives with the agent's
account of itself. That account is unavailable when the subject is code in general, and
`docs/review/break-oracle.md` refuses to score the `does` axis against it, because the oracle's answer key
*is* that message.

**What either answer costs.** "An agent's change" makes the wide corpus the only honest one, makes the
agent's own note part of the screen, and makes the thing being reviewed a claim plus a diff. "Code" keeps
the subject verifiable without trusting a note, and gives up the one piece of material that says what the
change was for.

**Why nothing here settles it.** Every case in the corpus is a change this repository's own review signed
off on, which in this history means a change an agent wrote and a human read. There is no non-agent arm to
compare against, and building one means deciding this question first.

## 2. Is the unit of review the file, or the claim?

**What bears on it.** The file as a unit is measurably what loses the reader. Policies that spend the budget
*across* files beat policies that spend it *down* them, in both corpora and in opposite directions of the
ordering verdict: forty lines of each ranked file takes the narrow miss rate from 32% to 14%, and one hunk
per file is the best of seven policies on whole changes at 54%. Reading rank one until it is finished costs
the whole half hour.

The one piece of per-file state the window keeps is also where it is wrong. A file marked viewed removes
every one of its ten hunks from F7's reach, including a second finding further down, while the ⌘5 row for
that file keeps its rank, its reach number and its sentence unchanged. Over twenty such files the reader's
107 F7 stops become 5, and across the production band 89 hunks stand behind a defect in a file that has
already been visited.

Against the claim: nothing in the tree detects one. The nearest runnable thing is a region — nine of them,
in `docs/review/reading-protocol.md` — and the regions are detected from the diff, not from anybody's
statement of intent.

**What either answer costs.** The file costs nothing new: it is what git hands over, and every reader
already knows what one is. The claim costs an author. Somebody, or something, has to write what the change
claims, and then the tool is reviewing a text that nobody checked against the code — which is a second
review surface, not a smaller one.

**Why nothing here settles it.** A claim corpus does not exist, and it cannot be derived from this history
the way the defect corpus was, because a commit message is the author's account and not a unit anybody read
against. Deriving one means deciding what a claim is, which is the question.

## 3. Is telling you what you have not seen kakapo's job?

**What bears on it.** The device exists and is measured: `src/viewer/31-attention.js`, off until
`attentionStart()` is called, with `test/attention-telemetry.test.mjs` holding it to four distinct facts —
a region seen, one the reader's reach passed without dwelling, one reached, one merely laid out. It was
built as an instrument whatever is decided here, which is why the decision is not blocked on code.

What bears against answering it with this corpus: every case hides exactly one defect. A corpus with one
needle per case can score *finding*, and cannot score *coverage*, because a reader who has seen the needle
has nothing left to have missed. This is the only recommendation in `docs/review/what-to-build.md` the
corpus cannot put a number against, and it is said there in those words.

**What either answer costs.** "Yes" makes kakapo keep state about a person: where they have been, not just
what the change is. Everything else the window knows it can recompute from the repository. "No" leaves the
second half of the verb this round was set — *know what you have not yet looked at* — to the reader's
memory, which is exactly what the one existing mechanism, a viewed tick, already gets wrong.

**Why nothing here settles it.** Scoring coverage needs a case with more than one finding and two reader
arms, one told what it has not seen and one not. That is a different corpus, and which one to build depends
on the answer.

## 4. Does kakapo answer questions, or only show code?

**What bears on it.** The gap between the two axes is the whole question. Blind readers given a screen and
nothing else scored 89.6% on what the change *does* and 55.8% on what it might *break*
(`perf/break-oracle.json`, 10 cases, 20 scored reads). What the code is comes off a screen. What it
endangers does not.

Two numbers sharpen it. A defect that is *absent* code scored 0.75 of 3 against 1.91 for a defect that has
text — absent code has no pixels, and no amount of showing finds it. And 14 of 20 reads put "who calls
this, is this wired up" among their top three questions, which the window already answers with a keystroke
they did not press.

**What either answer costs.** Answering means being wrong sometimes with the authority of the tool, and it
means the tool holds an opinion a reader may stop checking. Showing means the reader is wrong silently,
which is the failure these numbers are made of.

**Why nothing here settles it.** The oracle scores a *reader's* answer against a known one. To score the
tool's answer the tool has to have one, which is the decision.

## 5. Is it a solo local tool, or a place a second person enters?

**What bears on it: nothing measured here.** This is the honest answer and it should not be dressed up.
Every device in this round has exactly one reader. Two readers per case in `docs/review/break-oracle.md`
read independently and never saw each other's answers; the scorer agreement there (29 of 40 triples exact,
40 of 40 within one level) is a fact about scoring a transcript, not about two people reading a change
together.

The one adjacent fact is a decision the tree already made and this round did not test: a review's comments
live under `.git/kakapo/` in the checkout being read, so they are per clone and travel with nothing.

**What either answer costs.** Unmeasured, in both directions. Which is the reason it is on this list rather
than in a recommendation.

**Why nothing here settles it.** Measuring a second reader needs a second reader, and every instrument
built here scores a lone one.

## What answering one of these changes

Each answer moves a specific gate, which is the test of whether it was really an answer:

| answering | changes |
| --- | --- |
| 1, towards the agent's change | `scripts/seed-corpus.mjs` builds wide by default, and the narrow band becomes the special case rather than the headline |
| 1, towards code | `--with-why` and the `does` axis of `scripts/break-oracle.mjs` both lose their answer key and have to be rebuilt from something else |
| 2, towards the claim | a claim corpus has to exist before `scripts/reading-protocol.mjs` can score a protocol over claims |
| 3, towards yes | `attentionStart()` acquires a caller, and a corpus with more than one needle per case has to be derived |
| 4, towards answering | the oracle in `docs/review/break-oracle.md` needs a second subject: the tool's answer, scored the way a reader's is |
| 5, towards a second person | every device in this directory measures one reader and would have to be paired |
