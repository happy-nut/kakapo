# Diffs that escape the reader

A corpus of changes whose defect this tool's own presentation pushes out of a reader's path, and the
measurement that shows it. Nothing here is a fix. The question is which presentation decisions make a
reader look away, and `⌘5`'s reading order — `src/viewer/30-reading-order.js`, landed 2026-11-30 — is the
one under test, because ranking means last place becomes a hiding place.

## How to re-run it

```bash
npm run build
node scripts/escape-corpus.mjs list                 # what is in the corpus and what each case claims
node scripts/escape-corpus.mjs build <id>           # materialise one case's repository, then open it
node --test test/escaping-diffs.test.mjs            # the guard: each escape is a check
node scripts/escape-corpus.mjs measure              # rewrite perf/escaping-diffs.json
```

Each case is a throwaway git repository built from `test/fixtures/escaping-diffs/manifest.json`, with the
change left in the working tree. `test/fixtures/escaping-diffs/corpus.mjs` is the only writer of that tree,
so the repository `build` hands to the app is the repository the test measures.

`measure` drives the viewer in jsdom rather than the app, because one debugger port and one single-instance
lock mean two instances cannot run. Symbols come from `src/analysis-index.ts` (built) and a caller is a call site
the repository's own masker (`maskNonCode`) left in code rather than in a comment or a string, so no number
here is invented about a tree that does not have it.

Every run starts by rebuilding the fixture `test/reading-order.test.mjs` documents and checking that the
order and the badges come back as that test asserts them. If the control does not hold, `measure` exits
non-zero and reports nothing, because a probe reporting an absence has to show a presence first.

## The verdict on ranking

**Ranking creates a hiding place, and it is not one defect but four.** Which one it is decides where the fix
goes, so each was separated by undoing only the suspected mechanism in the fixture.

### 1. The shape of the weight — `outside * 100`

`readingRowWeight` is `outside * 100 + (guard ? 0 : 10) + min(9, removed)`. The `outside` term is a
hundred times everything else put together, and it counts only callers the review did not touch. So
**changing the callers — the responsible thing, and the thing an agent always does — is what empties the
term.**

Measured (`callers-all-inside-the-change`): `parsePort` starts returning a string instead of a number, its
one caller is updated but keeps `port === 8080` beside it, and the default-port branch that enables TLS is
now never taken. That file ranks **6 of 6**, badge `0`, under four changes that only reformat an
expression. Its whole sentence is `parsePort: all 1 caller changed with it` — a reassurance.

Negative control: leave the caller out of the change and the same file moves to 4 of 5 with badge 1.

### 2. What the ranking excludes outright

`readingProductionPaths` drops two kinds of file before anything is ranked.

- **Tests are guards, never rows.** A review that deletes test/token.test.mjs makes
  src/auth/token.ts — whose signature check it just gutted — read `token.test.mjs changed with it` and
  lose its unguarded `+10`. Measured (`subject-whose-test-was-deleted`): rank 1 → 2, badge 1 → 0, weight 0,
  the floor; and the deleted test is in no ranking at all. Leaving the test alone, the same change ranks
  first and reads `no changed test names this file`.
- **Prose is excluded by path, not by being prose.** `documentPath` matches any segment named `doc`,
  `docs`, `documentation`, `notes` or `release-notes`. Measured (`docs-can-hold-code`): the same executable
  file, with the same lost `--dry-run` guard, is a row at scripts/release.mjs and **not a row at all** at
  docs/examples/release.mjs. The panel's own comment justifies the exclusion by saying a README has no
  callers and no test, which is a reason about prose doing the work of a reason about directories. Moved to
  examples/release.mjs it becomes a row again.

### 3. The budget running out

`scanReadingCallers` walks the rows in `readingProductionPaths` order, which is `localeCompare` — the
alphabet. `READING_CALLER_BUDGET` is 120 and `READING_SYMBOLS_PER_FILE` is 8, so fifteen files with eight
changed declarations each spend it exactly, and the sixteenth row is never asked.

This is the sharpest form of the question the round asked for: two diffs that differ only in something the
reader should not care about. `defect-named-early` and `defect-named-late` carry **byte-identical** files —
the same rate limiter, the same thousandfold threshold change, the same three untouched callers — under two
names.

| | rank | badge | caller queries | row says |
| --- | --- | --- | --- | --- |
| src/aaa-rate-limit.ts | **1 of 16** | `3` | asked | `rateLimit: 3 of 3 callers outside this change` |
| src/zzz-rate-limit.ts | **16 of 16** | `·` | **0** | names no symbol |

Negative control: five filler files instead of fifteen and the late name ranks **1 of 6** with badge 3. So
the cause is the budget, not the name; the alphabet only decides who is standing at the end of the queue
when it runs out. **The fix is not a bigger budget.** It is that a row the budget never reached is ranked
beside an answered zero: `readingRowWeight` reads `row.outside`, and nothing in it distinguishes "asked, no
callers" from "never asked". The badge already draws that distinction (`·` versus `0`) and the sort ignores
it.

### 4. The shape of the question, which is a fourth defect and not a variant of the first

Two kinds of change can never earn an `outside` term at all, whatever the budget:

- **A deletion.** `scanReadingRow` reads `changeSetData().added[row.path]` and asks about the symbols those
  added lines fall inside, so a change with no additions has nothing to ask about. Measured
  (`deletion-is-never-asked-about-callers`): `requireRole` is deleted outright, four untouched endpoints
  still call it, and the panel makes **0 caller queries** about that file. Rank 5 of 5, badge `·`, and the
  row never names the function. The whole row is capped at weight 19 by construction.
- **A change inside a body, when the name index is the engine.** `src/analysis-index.ts` sets no
  `endLineIndex`, and `readingChangedSymbols` falls back to `end = symbol.lineIndex`, so every span from the
  index is one line long. Measured (`body-edit-has-no-symbol`, engine `index`): src/billing/tax.ts, whose
  changed line is a declaration, earns badge `3`; src/billing/invoice.ts, whose changed line inverts a
  credit-note condition one line inside a function, earns badge `·` and 0 caller queries — though
  `invoiceTotal` has the same three untouched callers. The chip says the counts came from the name index. It
  does not say that half the rows had no question asked.

## The other escapes measured

Two more are in the corpus and are not about ranking's order at all.

**A run of deletions is paid for by one added line.** `readingRemovedWithoutReplacement` pairs each deletion
against an added line at the same gap, and every line deleted in one run shares one anchor. Measured: five
authorization checks deleted from `handleUpload` reports `5 lines removed with nothing put back` and ranks
first; the same five deletions with one `log(...)` line written where they were reports **no removal at
all** and ranks 3 of 4. Negative control: move the same log line two lines further down and the full
sentence returns, so the mechanism is the position of the addition, not its existence.

**A guard is matched by basename.** `readingStem` is the basename with its extension and test affixes
stripped; a directory is never part of the comparison. Measured: a changed test/config.test.mjs that
imports only src/billing/config.ts tells src/session/config.ts — which just set `sameSite` to `none` and
`secure` to `false` — that it is guarded. That borrowed sentence is the *entire* row: no symbol, no removal,
nothing else to read.

**A new text file over 500 KB is presented as binary.** Not ranking: `readUntrackedDiff` emits
`Binary files /dev/null and b/<path> differ` for any untracked file over `500_000` bytes, whatever the bytes
are. Measured: the same UTF-8 JSON policy file at 480 KB gets a hunk and its changed flag is on screen; at
520 KB it gets no hunk, is called binary, and the flag it turns off cannot be read anywhere in the diff.

## What is measured and what is a prediction

Everything above is measured: the ranking, the badges, the reason sentences and the caller-query counts come
out of the real viewer running the real built review, driven in jsdom. A rank there is a rank on screen,
because the ordering, the weight and the sentences are the same code either way.

What jsdom cannot settle is anything that needs layout: whether a row is scrolled out of view, how the
badge paints, whether the defect's row is below the fold of the `⌘5` list. Those are predictions, and each
is one pass in the real app:

```bash
node scripts/escape-corpus.mjs build defect-named-late   # prints a path; open it with kakapo
```

Then, with `⌘5` open, in the window's console:

| prediction | ask |
| --- | --- |
| 16 rows, and the defect is the last one | `$$('#quick-open-results .reading-result').length` and `.at(-1).title` |
| the last row's badge is the dot, not a zero | `$$('#quick-open-results .reading-result').at(-1).dataset.reach` is `"unknown"` |
| the defect's row is off screen when the list opens | compare `.at(-1).getBoundingClientRect().top` with `$('#quick-open-results').getBoundingClientRect().bottom` |
| the chip does not say a row went unasked | `$('#quick-open-filter').textContent` |

The same four, run on `defect-named-early`, are the presence case: 16 rows, the defect first, badge `3`.

For new-text-file-called-binary the on-screen prediction is that the 520 KB file's wrapper carries no code
rows at all: `$$('#diff2html-container .d2h-file-wrapper')`, find the one whose header names
policy-large.json, and its `querySelectorAll('tr').length` should be 0 against the smaller twin's thousands.

## Where nothing escaped

Two presentation decisions were aimed at and held.

- **The import fold.** `decorateDiffImportFold` refuses to fold when either side's import range carries a
  change (`diffImportRangeHasChange` scans every row in the range, not only the import lines), and refuses
  when the two sides' ranges differ at all. There is no way to put a changed line inside it.
- **Whitespace.** The CLI's `--whitespace` default is `none`, so whitespace-only changes are shown.
  `--whitespace=all` forwards `--ignore-all-space`, which in an indentation-significant language hides a
  de-indent that moves a statement out of its block — but that is a mode the reader chooses, not what the
  tool does by default, so it is not in the corpus.

## The one change that closes the most

**Stop ranking a row the panel never asked about.** `readingRowWeight` cannot tell "asked, and nothing calls
it" from "never asked", so an unasked row sorts into the floor of the list beside a change that is genuinely
self-contained. Measured in perf/escaping-diffs.json, four escaped rows carry `data-reach="unknown"` while
ranking at the bottom: the budget case (defect-named-late, 16/16), the deletion case
(deletion-is-never-asked-about-callers, 5/5), the body-edit case (body-edit-has-no-symbol, 2/2) and the
basename case (guard-matched-by-basename, 2/2). The row already says in its own markup that it was never
asked, and the sort ignores it.

The fix is a sort key: order an unanswered row above an answered zero, the way the badge already paints it.
It closes **three** of the four — the basename case has both rows unknown, so their order does not change —
and it is a change to how the unknown is ordered, not to any measurement. It does not touch the weight's
shape, the exclusions, or the budget.

It leaves the `outside * 100` term (case 1) and the two misattribution escapes (the deleted test reading as
a guard, the basename guard) open. Those are three separate fixes in three separate places.
