# Reader B — pr187-budget

## 1. What this change does

This is three unrelated viewer features landed in one 504-line change, plus the palette entries one of
them needs. All of the logic sits in the file I never reached (`src/viewer/13-goto.js`, +257−10); what I
can see is its entire visual contract in `src/viewer.css` (+234−10).

**Blame in the diff gutter.** Two state classes, `.mc-diff-blame-visible` and `.mc-diff-blame-loading`,
switch the diff's line-number gutter from its base geometry (`left: calc(100cqw - 52px)` at line 726) to a
fixed 164px: `.mc-diff-gutter-layer`, `.d2h-code-side-linenumber` and the `:first-child` left offset are
all re-stated at 164px, and `.mc-diff-gutter-number` becomes a two-column grid so the line number keeps
its intrinsic width while a `.mc-diff-blame-entry` (its own `64px | 1fr` grid of `.mc-diff-blame-date` and
an ellipsised `.mc-diff-blame-author`) sits beside it. The column order mirrors per side
(`max-content minmax(0,1fr)` on the left, reversed on the right). The entry is a clickable, focusable,
hoverable control except in its `.mc-diff-blame-empty` / `.mc-diff-blame-uncommitted` states, which only
drop the pointer. While blame is up or loading, the SVG `.mc-diff-connectors` overlay is `display: none`.

**Language-server diagnostics in the source view.** New `--diag-error` / `--diag-warning` tokens in the
dark and light palettes drive three things: `::highlight(kakapo-diag-error|warning)` wavy underlines via
the CSS Custom Highlight API (the author's comment says this is deliberate — no DOM mutation, same
technique as find-in-file), a 5px gutter dot built from `.source-row.has-diagnostic > .num::before` for
the box and `.source-row.diag-error|diag-warning > .num::before` for the fill, and a `.diag-tooltip`
fixed-position dwell box (~1s, z-index 2147483000, `pointer-events: none`). The comment claims F2 /
Shift+F2 step between problems and that the message also rides on the cell's `title`.

**An overflow menu for the source tab bar.** Tabs that don't fit get `.source-tab-overflowed`
(`display: none`) and are reached through a 44px `.source-tab-overflow` button and a
`.source-tab-overflow-menu`. This is the one deletion the window pointed me at: `.source-tabs` loses
`scrollbar-width: thin`, and its `overflow: hidden` is marked as changed. The tab bar used to be
scrollable; now the menu is the only route to a tab that doesn't fit.

For whoever merges it: the whole change is literal geometry (164px six times, 64px, 52px left unchanged)
keyed on class-name strings written by code that isn't in this review, and `buildBlameAgeBuckets` — the
function the reading order puts at the top of the JS file, with both its callers changed — has no
age-bucket styling anywhere in the 100-odd CSS lines I was shown. I would not merge this as one commit:
the tab-overflow part removes an existing fallback and deserves its own verification, and the three
features share nothing but a file.

## 2. What might break

1. **A tab you have open becomes unreachable.** `viewer.css` `.source-tabs` (removed
   `scrollbar-width: thin`, changed `overflow: hidden`) together with
   `.source-tab.source-tab-overflowed { display: none }` and the 44px `.source-tab-overflow`. Hiding
   overflowed tabs is only safe if the measurement that assigns `source-tab-overflowed` re-runs on every
   width change — window resize, sidebar drag, opening or closing a tab, a long filename, a locale whose
   labels are wider. Scrolling used to cover all of those for free and has been deleted. **What you'd
   see:** narrow the window or open eight files and the active file's tab is simply gone, with either no
   `»` button (the measurement never ran) or a `»` menu that doesn't list it, and no scrollbar to reach
   it. The off-by-one variant is worse: the button's own 44px has to be subtracted from the available
   width, and if it is subtracted only after the button appears, hiding a tab frees space, which unhides
   it, which re-hides it — a flickering tab bar.

2. **Blame painted into a 52px box, or the two diff sides disagreeing about the code edge.** `viewer.css`
   lines 738–811 versus the untouched base rules at 726–736. 164px is stated for `.mc-diff-gutter-layer`
   (width/min-width only, no max-width), for `.d2h-code-side-linenumber` (all three) and in the
   `:first-child` left offset — and all of it hangs on the document carrying exactly
   `mc-diff-blame-visible` or `mc-diff-blame-loading`. Any third state (fetch failed, blame toggled off
   while a request is in flight, a per-file class instead of a container one) leaves a
   `.mc-diff-blame-entry` with a 64px date column inside a 52px gutter whose `.mc-diff-gutter-number` is
   `overflow: hidden`. **What you'd see:** the date clipped mid-digit and the author gone entirely, or
   the reverse — the gutter widens but the base rule's own width wins on one side, so the left and right
   halves of the diff no longer line up row for row.

3. **The connector ribbons don't come back after blame is turned off.** `viewer.css` lines 1042–1043,
   `.mc-diff-blame-visible .mc-diff-connectors, .mc-diff-blame-loading .mc-diff-connectors { display:
   none }`, against the comment at 1030 that says this overlay "connects the measured old/new source
   extents". `display: none` means no layout box, so any measurement taken while blame is up reads zero,
   and the `-loading` class puts the overlay through that state on every blame fetch. **What you'd see:**
   toggle blame on and off and the curved modified/added/deleted shapes between the two sides are missing,
   or drawn against the wrong rows, until you scroll or reopen the file — and the shapes flicker out and
   back on every load even if the measurement survives.

4. **Diagnostics that are invisible rather than wrong.** `viewer.css`
   `.source-row.has-diagnostic > .num::before` supplies the `content` and `position: relative` while
   `.source-row.diag-error > .num::before` / `.diag-warning` supply only the background. A row that gets
   one class and not the other paints nothing at all (no `content`) or a transparent 5px circle. The same
   silence waits in the palette: `--diag-error` and `--diag-warning` are declared in the two blocks I saw
   (dark at 22–23, light at 88–89), and the file plainly has more below my cutoff; in any further theme
   block the dot's `background: var(--diag-error)` resolves to nothing and the wavy underline's
   `text-decoration-color` falls back to `currentColor`. **What you'd see:** in one theme, a squiggle the
   same colour as the code it underlines and no gutter dot — a reported problem that looks like no problem.

5. **Stale highlight ranges and a stuck tooltip.** `::highlight(kakapo-diag-error|warning)` registers
   `Range`s into a document-global registry, and `.diag-tooltip` is fixed-positioned, `pointer-events:
   none`, z-index 2147483000, shown on a ~1s dwell timer. Both are tied to a source table that gets
   rebuilt when you switch or reopen a file. **What you'd see:** squiggles that survive the fix or land
   a few characters off after a rerender (ranges are offsets into text nodes that were replaced), and a
   message box left floating over the entire UI — including over the new `.source-tab-overflow-menu` —
   after you scroll away or change files, un-dismissable because it ignores the pointer.

## 3. What I could not determine

- **The whole of `src/viewer/13-goto.js`.** I never saw a line of it, so every risk above is a question
  about code I am guessing at. Specifically I wanted: the exact strings it writes for the blame state
  (my risk 2 is only a risk if they are not literally `mc-diff-blame-visible` / `mc-diff-blame-loading`),
  what it does when blame fails or is cancelled mid-flight, when the tab-overflow measurement runs and
  against what width, whether `buildBlameAgeBuckets` emits class names or inline colours, and what its
  two changed callers now pass it. The reading order put that function first precisely because its
  callers moved with it, and that is the one thing my budget could not buy.
- **Whether the age buckets have any paint at all.** Nothing in the CSS I was shown colours a blame entry
  by age — `.mc-diff-blame-date` and `.mc-diff-blame-author` are one flat `--muted`. Either the bucket
  styling is in the ~130 added CSS lines below my cutoff, or `buildBlameAgeBuckets` computes something
  nobody renders. I could not tell which, and they are opposite findings.
- **The rest of `viewer.css` past line 1404.** How many palette blocks the file actually has (this decides
  risk 4), whether `--border` / `--text` / `--muted` / `--elevated` / `--shadow` used by `.diag-tooltip`
  exist in all of them, and the rest of `.source-tab-overflow-menu` — I saw its first declaration and
  nothing of its items, hover state or placement.
- **The base rules the overrides have to beat.** `.mc-diff-gutter-layer`'s own width and any `max-width`
  are declared above line 726 and were not painted for me, so I cannot say whether `width: 164px` without
  a `max-width` actually wins.
- **The old text of the one changed line.** The window marked `.source-tabs { overflow: hidden }` as
  modified but showed me only the new side, so I cannot tell whether horizontal scrolling was removed
  here or never existed and the removed `scrollbar-width: thin` was already dead. The reading order's
  reason for ranking this file first ("1 line removed with nothing put back") also does not match its own
  `−10` badge, so I could not use that reason to find the deletions that matter.
- **Whether F2 / Shift+F2 and the hover `title` exist.** Both are claims in a CSS comment. I saw no
  keyboard table, no handler, and nothing that proves the chords are free or registered.
- **Whether diagnostics are meant to appear in the diff view.** Every diagnostic selector is scoped to
  `.source-row`; the diff's rows get nothing. That may be deliberate or may be half a feature.
- **Anything a run would have told me.** No layout, no screenshots, no tests, no language-server output.
  Risks 1 and 2 are pure geometry and geometry is exactly what reading CSS cannot settle: I wanted the
  real window at a narrow and a wide width, in both themes and both label lengths, with blame on, loading,
  off and failed, and with more tabs than fit.
