# What to build, and what the numbers say it would buy

Everything here is a recommendation with a number against it. Nothing in this file has been built, except
where it says it has. The round that produced it built measuring devices, not features, and the two things
it did change in `src/` are both defects the devices found while measuring: a call hierarchy that reported
a server's silence as the review's answer, and a bundle that threw at load.

The costs are written the way the reader pays them: screen space, keystrokes, and new concepts to hold.

## Build

**1. Spend the budget across the ranking, not down it.** ⌘5 already ranks well enough; what loses the
reader is that opening rank one and reading it costs the whole half hour. Reading forty lines of each
ranked file in turn takes the miss rate from 32% to 14% over 37 cases, and finds the defect where today's
behaviour does not nine times against two (one-sided p = 0.033). It is the same ranking, so none of the
alphabetical confound applies to it.

*Costs the reader:* no screen space and no new concept — it changes what Enter does in a panel that already
exists, or adds one chord beside it. The thing it takes away is "I finished this file", which is a real
loss and the reason this is a recommendation rather than a change.

**2. Stop refusing to list a changed test or a changed document.** On three of 37 cases the panel renders
empty, and at a 3,200-line budget every other order is at 0% while ⌘5 stays at 8%. No budget fixes it. The
refusal saves a measured 28% of changed files and 28% of changed lines, so the thing to build is a row
that says what it costs, not an unconditional listing: rank them last, with their own sentence, and let
the reader see that they are there.

*Costs the reader:* rows in a list that is today shorter, and nothing else.

**3. Give the panel a terminator.** It says how many rows it ranked and never says how many are left. A
reader has no way to tell "I have read what matters" from "I ran out of time", and the one state the window
does keep — a file marked viewed — removes ten of ten hunks from F7's reach while the ⌘5 row for that file
keeps its rank, its reach number and its sentence unchanged. Across the production cases, 84 hunks stand
behind a defect in a file that has already been visited.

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

**A different ranking function.** Eight orders were scored against ⌘5 over the corpus, including one
designed from a radiology search pattern. At 400 lines nothing separates, not even putting the defect's
file first. At 150 the only clean winners are the ones that reach more files per line, and they carry no
signal at all. Reach itself is real — the defect's file sits at 0.30 of the reach ranking where 0.50 would
be no information — but the ranking has no term for what a row costs to read, and that is recommendation 1,
not a new weight.

## What this still cannot decide

Five questions came out of this round that no measurement in it answers, because they are not measurable
without first choosing an answer. They are listed in the handover, not here.
