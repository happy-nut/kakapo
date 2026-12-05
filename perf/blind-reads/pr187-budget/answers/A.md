# Reader A — pr187-budget

**1. What this change does.**

This is three separate user-visible features landed as one change, plus the palette entries one of them
needs. It is a dirty tree, not a commit: the window says it is comparing `HEAD→Working tree`, so there is no
commit message or branch to lean on, and the two files are `src/viewer.css` (+234−10) and
`src/viewer/13-goto.js` (+257−10) — roughly half the change is paint and half is behaviour.

The first feature is language-server diagnostics in the source view. `viewer.css` gets two new theme tokens,
`--diag-error` and `--diag-warning`, in both the dark and the light palette, and then three markers that use
them: `::highlight(kakapo-diag-error)` / `::highlight(kakapo-diag-warning)` paint a wavy underline on the
exact problem span through the CSS Custom Highlight API (so the row's DOM is not rewritten — the file's own
comment says it is the same technique as find-in-file, which already has `::highlight(kakapo-file-find)`
above it); `.source-row.has-diagnostic > .num::before` paints a 5px dot in the line-number cell, coloured by
a second class, `.diag-error` or `.diag-warning`; and `.diag-tooltip` is a fixed-position dwell tooltip
(`z-index: 2147483000`, `max-width: 460px`, `pointer-events: none`) for the message. The comment also claims
F2 and Shift+F2 step between problems in the file and that hovering shows the message via the cell title.

The second is blame inside the diff gutter. Two container classes, `.mc-diff-blame-visible` and
`.mc-diff-blame-loading`, are the switch: while either is set, the gutter layer and
`.d2h-code-side-linenumber` go from 52px to a hard 164px (and the left pane's gutter offset from
`calc(100cqw - 52px)` to `calc(100cqw - 164px)`), `.mc-diff-gutter-number` becomes a two-column grid holding
the line number beside a new `.mc-diff-blame-entry` (itself a `64px | 1fr` grid of `.mc-diff-blame-date` and
an ellipsising `.mc-diff-blame-author`, clickable, with hover and focus-visible states and `cursor: default`
for the `-empty` and `-uncommitted` cases), and `.mc-diff-connectors` — the SVG ribbon overlay between the
two panes — is switched off with `display: none`. The reading order points at `buildBlameAgeBuckets` in
`13-goto.js` and says both of its callers changed with it, which is the only thing I know about the logic
half: the function is new or its contract moved, and no third caller was left behind.

The third is an overflow menu for the source view's file tabs. `.source-tabs` stops scrolling — line 1351 is
modified (it reads `overflow: hidden` now) and `scrollbar-width: thin` is deleted with nothing put back,
which is the deletion the reading order flagged — and instead tabs that do not fit get
`.source-tab-overflowed { display: none }` and are reached through a 44px `.source-tab-overflow` button and a
`.source-tab-overflow-menu`. The measurement that decides which tabs are overflowed is not in this file.

For whoever merges it: the behaviour of all three features lives in the file I did not get to, no test file
is touched anywhere in the change, and the three features are independent enough that they could have been
three changes — bundling them means one revert takes all three.

**2. What might break.**

1. **The file tabs lose their only fallback.** `src/viewer.css`, `.source-tabs` (the modified
   `overflow: hidden` at 1351 and the deleted `scrollbar-width: thin`), together with
   `.source-tab.source-tab-overflowed { display: none }` and the 44px `.source-tab-overflow`. Hiding
   overflowed tabs is now the *only* way they are handled: there is no scroll left. So every path where the
   measurement in the unshown JS is stale or never re-runs — narrowing the window, closing a tab, a long file
   name, the first paint before the monospace font loads — ends in an open file that is unreachable rather
   than merely off-screen. The specific arithmetic trap is that the `≫` button costs 44px of the same bar:
   if the fit is computed before it is inserted, the bar overflows by up to 44px and, with
   `overflow: hidden`, the thing that was supposed to rescue the hidden tabs is itself the child that gets
   clipped. What someone would see: open six or seven files, drag the window narrower, and tabs disappear
   with no `≫` button visible (or a `≫` cut in half at the right edge) and no way to scroll to them; the
   only way back to the file is to reopen it.

2. **Blame's two-class switch leaks, and takes the diff's connector ribbons with it.** `src/viewer.css`,
   every rule keyed on `.mc-diff-blame-visible, .mc-diff-blame-loading` (738–811), and in particular
   `.mc-diff-blame-visible .mc-diff-connectors, .mc-diff-blame-loading .mc-diff-connectors { display: none }`
   at 1042. Fourteen rules are doubled across a two-state class pair that nothing in CSS can clear, so the
   whole feature depends on the unshown code clearing both classes on every exit path — blame toggled off,
   the blame request failing, switching file or revision while it is still loading, a file with no blame at
   all (the `-empty` and `-uncommitted` entry classes say those cases exist). What someone would see: turn
   blame on and off again and the gutter stays 164px wide with the code columns still shoved sideways, or the
   SVG ribbons between the old and new panes never come back, until the window is reopened. The nastiest
   variant is `-loading` sticking after a failure: 164px of empty gutter, no blame text, no connectors.

3. **The blame column and the line number are mirrored on one of the two panes.**
   `src/viewer.css`, 761–768: `.mc-diff-gutter-number` is given
   `grid-template-columns: max-content minmax(0, 1fr)` under `.d2h-file-side-diff:first-child` and the
   reverse, `minmax(0, 1fr) max-content`, under `:last-of-type`. Swapping the template swaps the two columns'
   *widths*, not the children in them — auto-placement still puts the first child in column 1 on both sides.
   Nothing I was shown gives `.mc-diff-line-number` or `.mc-diff-blame-entry` a `grid-column` or `order`, so
   unless the unshown JS emits the two children in a different order per pane, one pane gets the line number
   in the wide column and the blame squeezed into `max-content`. The accompanying padding rules (775–784:
   `padding-left: 8px; text-align: left` on the left pane, `padding-right: 8px; text-align: right` on the
   right) say the intent is for the number to hug the code on both sides, which is exactly what a mirrored
   placement would defeat. What someone would see: with blame on in side-by-side, the right-hand pane is not
   the mirror of the left — the date/author block sits against the code and the line number floats toward the
   middle, and author names ellipsise at a different width on the two sides.

4. **The squiggle and the dot are two different mechanisms, so they disagree.** `src/viewer.css`,
   `::highlight(kakapo-diag-error)` / `-warning` (1214–1225) versus
   `.source-row.has-diagnostic > .num::before` and `.source-row.diag-error` / `.diag-warning` (1226–1238).
   One is a `Range` held in the highlight registry, the other is two classes on a row that must be set
   together — the dot has `content: ''` but gets its colour only from the second class, so `has-diagnostic`
   without `diag-error` is a 5px invisible dot and `diag-error` without `has-diagnostic` is no dot at all.
   Ranges also go stale when a row's DOM is rebuilt, which the source view evidently does (the file's own
   rules talk about rows being painted and re-painted), while a class on a row does not. What someone would
   see: fix the error and the underline or the dot stays behind on a line that no longer has a problem; or
   scroll a long file away from a diagnostic and back and the wavy underline is gone while the gutter dot is
   still there.

5. **A theme without the new tokens shows nothing rather than something.** `src/viewer.css`,
   `--diag-error` / `--diag-warning` (added at 22–23 in the dark block and 88–89 in the light block) read
   back by `.source-row.diag-error > .num::before { background: var(--diag-error) }` and by the
   `text-decoration-color` of both highlight pseudo-elements; and `.source-tab-overflow`'s
   `border-radius: var(--ui-radius-md) var(--ui-radius-md) 0 0`, whose token I never saw declared in either
   palette block. An undeclared custom property makes the whole declaration invalid, so the failure is
   silent: the gutter dot becomes transparent (an invisible marker, not a wrong-coloured one), the underline
   falls back to the code's own colour, and the overflow button loses its corners. The two palette blocks I
   saw are not symmetric with each other (`--chrome-selected-text` and `--chrome-vcs-new` appear only in the
   light one in my window), so I cannot tell how many themes there are to keep in step. What someone would
   see: in one theme, errors are underlined in the same colour as the code with no dot in the gutter, and the
   `≫` button is a square block in chrome colours sitting in a tab bar painted from the canvas tokens.

**3. What you could not determine.**

- **The whole behaviour half.** All 257 added lines of `src/viewer/13-goto.js` were past my budget. That is
  where every question above actually gets answered: who adds and removes `.mc-diff-blame-visible` and
  `.mc-diff-blame-loading` and on which exit paths; what `buildBlameAgeBuckets` returns and whether its two
  callers are the diff gutter and something else; who measures which tabs fit and whether the 44px button is
  in that measurement; who registers the ranges in `CSS.highlights`, when it clears them, and whether the
  row classes are cleared in the same pass; who binds F2 and Shift+F2. I ranked risks by the shape of the
  CSS contract, not by having seen the code honour it.
- **About 84 of the 234 added CSS lines.** I saw roughly 150 added lines of `viewer.css` and the window said
  there is more below. So I cannot assert the *absence* of any rule — specifically a `grid-column` or `order`
  that would settle risk 3, a declaration of `--ui-radius-md` that would settle risk 5, and any styling at
  all for whatever classes `buildBlameAgeBuckets` emits. No age-bucket class appeared in my window; the only
  blame colours I saw are derived from `--muted`, which would be odd for a function named for age buckets.
- **What line 1351 used to say.** The window marked it modified and showed me only the new text
  (`overflow: hidden`). I inferred the old value was a horizontal `overflow-x: auto` from the
  `scrollbar-width: thin` deleted beside it; if it was something else, risk 1 changes shape.
- **Whether F2 and Shift+F2 are free.** The only evidence that this change binds a keyboard shortcut is a
  CSS comment. Neither of the two files looks like a shortcut registry or a menu definition, so either the
  binding lives somewhere this change does not touch, or it is new and conflicts with whatever F2 already
  does. I had no way to list existing bindings.
- **Anything a keystroke would have answered.** No caller count for anything except `buildBlameAgeBuckets`,
  no go-to-declaration on `.mc-diff-blame-entry`'s writer, and no way to find who else reads
  `.source-row.has-diagnostic` — so I could not check whether find-in-file's existing row classes and the new
  diagnostic row classes can land on the same row and fight over `background-image` versus `::before`.
- **Any evidence it runs.** No diagnostics, no test run, no screenshot. I could not confirm the CSS parses,
  that `::highlight()` and `color-mix()` are available in the runtime this ships in, or that the 164px gutter
  does not collide with the `calc(100cqw - 164px)` offset at a narrow window width, which is where a 328px
  pair of gutters would first hurt.
- **Whether a test exists anywhere.** The change touches two files and neither is a test; the window says no
  changed test names in either. That does not prove the features are untested, only that this change adds no
  test and I could not look for an existing one.
