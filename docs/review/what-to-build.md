# What to build, and what the numbers say it would buy

Everything here is a recommendation with a number against it. Nothing in this file has been built, except
where it says it has. The round that produced it built measuring devices, not features, and the two things
it did change in `src/` are both defects the devices found while measuring: a call hierarchy that reported
a server's silence as the review's answer, and a bundle that threw at load.

The costs are written the way the reader pays them: screen space, keystrokes, and new concepts to hold.

## Build

**1. Spend the budget across the ranking, not down it — and let the change decide how far across.**
⌘5 ranks well enough; what loses the reader is that opening rank one and reading it costs the whole half
hour. How wide to spread depends on how many files there are, and the two corpora say so plainly. On a
change narrowed to production code, forty lines of each ranked file in turn takes the miss rate from 32%
to 14% and beats today's behaviour nine times to two (one-sided p = 0.033). On the same changes shown
whole — 34 files on average — forty lines each is already nine times the budget, that policy falls to 70%,
and one hunk per file wins at 54%. The recommendation is the shape, not the forty.

*Costs the reader:* no screen space and no new concept — it changes what Enter does in a panel that
already exists, or adds one chord beside it. The thing it takes away is "I finished this file", which is a
real loss and the reason this is a recommendation rather than a change.

**2. Keep refusing, and say so.** This started the round as "stop refusing", and what the wide corpus
actually shows is a decision whose two sides are closer than either of the first two readings claimed. On a
change as an agent hands it over, dropping every changed test and document is worth 8 points of miss rate —
⌘5 62% against the alphabet's 70%, the same pair from both instruments, and paired case by case the two
orders tie exactly, 17 against 17. Over 37 cases that is not a result. The price, on the other hand, is
exact: three of 37 cases put the defect inside a refused file, the panel renders empty, and the miss is
flat at 8% from 600 lines to 3,200 — no budget fixes it.

Which is the argument for the sentence rather than for either behaviour. Keeping the refusal is defensible
and removing it is defensible; shipping it invisibly is not.

So the thing to build is the sentence, not the listing: say how many files were left out and let the
reader ask for them. A reader who cannot see that a third of the change was filtered cannot tell a short
list from a complete one.

*Costs the reader:* one line in a panel that already has a summary line.

**3. Give the panel a terminator.** It says how many rows it ranked and never says how many are left. A
reader has no way to tell "I have read what matters" from "I ran out of time", and the one state the window
does keep — a file marked viewed — takes 107 of the reader's 107 F7 stops down to 5, measured over twenty
files, while the ⌘5 row for each keeps its rank, its reach number and its sentence unchanged. Across the
production cases, 89 hunks stand behind a defect in a file that has already been visited.

*Costs the reader:* one line of chrome in a panel that already has a summary line, plus the concept of a
visited row. It is the whole of "know what you have not looked at", and it is the only recommendation here
that the corpus cannot score, because every case hides exactly one defect.

**4. Sort a row nobody could answer above a row answered with zero.** Four of the escape corpus's cases
already carry `data-reach="unknown"` in the markup while ranking at the floor: the window knows nobody
asked and the sort ignores it. It closes three of the four hiding-place mechanisms.

*Costs the reader:* nothing. It is a comparison function.

**5. Put the callers beside the diff.** The reader's own answers rank "is this wired up, who calls this" in
their top three in 14 of 20 reads. That is most of a half hour spent asking the question the tool answers
with one keystroke they do not press, and it is why the real defect ends up ranked fourth. Five of ten
scored cases would have moved.

*Costs the reader:* a column or a popup, and this is the expensive one — it is the only recommendation that
puts something permanent next to the code.

## Do not build

**More diff on screen, or less.** Readers given the window's output truncated to their real 150-line budget
scored *higher* than readers given all of it, 66.7% against 60.4%. On the four cases short enough not to be
truncated the two conditions scored identically, which also says the reading order moved nothing there. The
constraint is what sits around the change, not how much change is on screen.

**An agent self-explanation panel, for telling the reader what might break.** The prototype is already
there — `review-bench --with-why` puts the introducing commit's own message on the screen — and the ceiling
on it is the reason not to wire it up for this purpose. Over 37 agent-band cases the note names an
identifier from the defect 4 times, and two of those four are the word `IntelliJ`; the control, the fix's
own message, names one 10 times, so the detector is not blind. Two to four cases in thirty-seven is the most
such a panel could be worth on the `breaks` axis, and readers already score 89.6% on `does` without it.
`docs/review/break-oracle.md` has the table. A note an agent is *instructed* to write about risk is a
different thing and this measures nothing about it.

*Costs the reader:* a block of prose above the diff, and the one thing on the screen that is not checkable
against the code.

**A different ranking function.** Eight orders were scored against ⌘5, including one designed from a
radiology search pattern. On narrowed changes nothing separates at 400 lines, not even putting the defect's
file first, and at 150 the only clean winners are the ones that reach more files per line and carry no
signal at all. On whole changes ⌘5 leads the table by 8 points and separates from none of them: 17 against
17 with the alphabet, 15 against 19 with git's order, 15 against 19 with the nine-region protocol. Reach
itself is real — the defect's file sits at 0.27 of the reach ranking where 0.50 would be no information —
but no reweighting measured here helps, and dividing the weight by what a row costs to read is the one
change that is reliably *worse* on whole changes, 4 cases cheaper against 24 dearer. Recommendation 1 is
not a weight. It is how far down one row the reader goes before moving to the next.

## What this still cannot decide

Five questions came out of this round that no measurement in it answers, because they are not measurable
without first choosing an answer. `docs/review/undecided.md` names them, puts beside each one what was
measured that bears on it, and says what either answer costs. It answers none of them.
