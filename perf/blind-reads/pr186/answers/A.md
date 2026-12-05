# pr186 — reader A

## 1. What this change does

This adds `src/viewer/05-keymap.js`, a single 470-line file that is the whole input layer of a
browser/Electron diff-review viewer: every keyboard shortcut, every click handler, and the app's boot
sequence. It is not a module. It declares one function (`isFloatingModalOpen`) and then runs a flat list of
top-level statements, so merely loading the file wires the app up.

Three parts, in order.

A single `document.addEventListener('keydown', ...)` with roughly thirty branches, arranged as a deliberate
priority ladder. First the two popups get right of refusal (`#quick-open` via `handleQuickOpenKey`, `#usages`
via `handleUsagesKey`). Then three "dock" chords that are placed on purpose *above* the focus guard so they
work while a dock panel has focus: `Cmd/Ctrl+Shift+'` maximizes the dock, `Cmd/Ctrl+(Shift+)/` and `.` open
the merged question/change-request views, `Cmd/Ctrl+Shift+N` toggles the memo. Then the focus guard itself —
`if (isFloatingModalOpen()) return;` — which stands every remaining shortcut down while the settings modal is
up or a dock owns focus. Below the guard: `Cmd+1`/`Cmd+0` switch the Files/Changes tab (and `Cmd+1` first
tries to open the diff's current file as source so the tab lands on something real); `Tab`/`Shift+Tab` move a
notional horizontal cursor between sidebar tree and content pane, except that in the diff view `Shift+Tab`
instead flips the caret between the old and new panes; bare `?` and `>` open the comment composer and bare
`<` toggles "viewed" for the current file and auto-advances to the next unviewed change; `Alt+Arrow` is
word-wise caret motion; `PageUp/Down` scrolls the diff or source scroller by hand because neither is a
focusable scroller; double-tap of the *same physical* `Shift` within 300 ms opens Search-Everywhere-style
quick open; `Cmd+Shift+F` / `Cmd+E` open quick open scoped to content / recents; `Cmd/Alt+Enter` runs an HTTP
request at the caret in `.http` files; `Cmd+Down` and `Cmd+B` are go-to-declaration; `Cmd+Arrow` is
line-start/line-end, and in the diff a second press at the edge crosses to the adjacent pane;
`Cmd+Shift+[`/`]` cycles source tabs and `Cmd+[`/`]` walks cursor history; `F7`/`Shift+F7` is next/previous
change, with a special case that forward `F7` from the source view enters the diff at the open file's own
hunk unless that file is already marked viewed.

Then the mouse layer: delegated `click` handlers on `#changes-panel`, `#files-panel`, `.activity-rail`,
`#source-tabs`, `#source-body` and `#usages-results` (delegated deliberately, because the diff is re-rendered
in place on a watch tick and per-element listeners would die on the new nodes), a capturing `Escape` handler
for the image lightbox, and a `copy` handler.

Then boot, as straight-line statements: `applyI18n()`, `populateHttpEnvSelect()`, a symbol index scheduled
only when `REVIEW_LAZY_LOAD` is off, `restoreUiState()` with a fallback that picks the opening view from
`#hunk-N` in the hash / whether there is a diff at all / the lazy flag, `initSourceTreeFolds()`, `syncRail()`,
a 1.5 s `checkForLiveUpdate` poller skipped when Electron's IPC update hook exists, `beforeunload` →
`saveUiState`, removal of the boot overlay after two `requestAnimationFrame`s, and two IIFEs:
`setupSidebarResize` (drag the `.sidebar-resizer`, clamp 180–640 px minus the rail width, persist to
`localStorage`) and `setupDiffCaret` (mark the diff container read-only, block `beforeinput`/`paste`/`drop`/
`dragstart` and printable keys outside comment rows, set the caret from a click, `ensureDiffCursor()`).

So: a lot of behaviour, and all of it is load-order and global-state dependent. It reads about sixty
identifiers it does not define (`quickOpen`, `quickInput`, `treeFocusIndex`, `lastShiftAt`, `diffCursor`,
`viewerCursor`, `selectionAnchor`, `sourceByPath`, `sourceTabs`, `REVIEW_LAZY_LOAD`, `watchEnabled`,
`isDockFocused`, `toggleDockMaximized`, `openMergedView`, `openMemoView`, `next`, `setActive`, …) and defines
almost nothing. Reviewing it is almost entirely a question of what is around it, and that is not in this
material.

## 2. What might break

1. **The sidebar tree becomes unreachable from the keyboard in the diff view, and `Shift+Tab` does nothing on
   exactly the lines a reviewer cares about.** In the `keydown` listener, the `event.key === 'Tab'` branch
   (file line 65): under `event.shiftKey`, if `isDiffViewVisible() && diffCursor` it always `return`s — so
   `focusTree(...)` on line 80, which is its only call site in this file, is dead whenever the diff is up with
   a cursor, and `ensureDiffCursor()` at line 468 means a cursor essentially always exists. Worse, inside that
   branch the cross-pane move only happens `if (isDiffCodeRow(tabRow))`; for an added line the `old` row at
   the same `rowIndex` is the empty placeholder side-by-side diffs put opposite it (and vice versa for a
   deletion), so the guard fails and the key is swallowed with no effect. What you would see: in the diff,
   `Shift+Tab` works on context lines and is a silent no-op on every `+`/`-` line, and once you are in the
   diff there is no key that puts focus back on the file tree (plain `Tab` calls `clearTreeFocus()`, and the
   container's `focusin`/`mousedown` handlers clear it again).

2. **The merged views open on chords that do not require Shift, including `Cmd+.`** — the branch at file line
   27 tests `(event.metaKey || event.ctrlKey) && !event.altKey && (event.code === 'Slash' || event.code ===
   'Period' || …)` and never tests `event.shiftKey`, although the comment above it (lines 18–19) documents
   these as `Cmd/Ctrl+Shift+/` and `+.`, and both sibling branches in the same block *do* test `shiftKey`.
   Because this branch sits above the `isFloatingModalOpen()` guard on purpose, it also fires while a dock
   panel owns focus. What you would see: plain `Cmd+/` and plain `Cmd+.` yank you into the merged
   question/change-request view from anywhere except the settings modal — including while typing in the
   terminal or memo dock, where `Cmd+.` is a common "cancel"/abort key, and `event.preventDefault()` means
   nothing else ever receives it.

3. **The pending double-Shift quick open is not cancelled by the keys most likely to be pressed between the
   two Shifts.** The reset `if (event.key !== 'Shift') { lastShiftAt = 0; lastShiftSide = 0; }` is at file
   line 150, and its own comment claims a non-Shift keystroke cancels the pending state — but fifteen
   `return;` statements sit above it (the three dock chords, `Cmd+1`, `Cmd+0`, `Tab`, `?`/`>`, `<`,
   `Alt+Arrow`, `PageUp/Down`, and the popup handlers), and every one of them leaves `lastShiftAt` intact.
   What you would see: `Shift` → `Cmd+]` (or `Cmd+1`, `<`, `PageDown`, `Tab`) → `Shift` inside 300 ms still
   pops the quick-open overlay over your work, which is the exact complaint the comment says was fixed; it
   will look intermittent because it depends on which key you pressed in between.

4. **`Cmd+1` from the diff lands on a blank or stale source pane in the case it was written for.** Same
   listener, the `event.key === '1'` branch (file lines 42–55): it opens the file only
   `if (dpath1 && sourceByPath.has(dpath1))`, then unconditionally does `setTab('files')` and
   `focusOpenFileInTree()`. Line 377's own comment says that under `REVIEW_LAZY_LOAD` the source blob and the
   index are deferred until the first source-view open, and line 385 says lazy repositories open straight to
   the diff — so on a big repository `sourceByPath` can be empty at precisely the moment this runs. What you
   would see: in a large repository, `Cmd+1` from the diff switches to the Files tab but the source pane stays
   blank (or shows the previously opened file), and the tree focus lands on nothing — the comment's
   "stale/blank source pane" failure, unfixed.

5. **`Cmd/Ctrl+Shift+'` still maximizes the dock while the settings modal is open.** The `event.code ===
   'Quote'` branch at file line 22 is the only one of the three dock chords that does not test `settingsUp`,
   even though `settingsUp` is computed one line earlier for this block and the comment at line 20 says "these
   stand down while it is up". What you would see: with Settings open, `Cmd+Shift+'` resizes/maximizes the
   dock behind the modal, and the modal's own `Escape`/editing handling now sits over a changed layout.

## 3. What you could not determine

- **Where this file is loaded, and whether it replaces something.** The change is this one new file and
  nothing else — no script tag, no bundle or slice manifest, no load-order array, and no file shown losing
  this code. I cannot tell whether the file is wired in at all (in which case no shortcut works) or whether
  an older copy of the same handlers is still being loaded beside it (in which case every listener here is
  registered twice: `preventDefault` does not stop the second listener and nothing calls
  `stopPropagation`, so `<` would toggle viewed twice and look inert, quick open would open twice, and
  `setInterval(checkForLiveUpdate, 1500)` would run two pollers). `files.md` lists one file; `absent.md` says
  untouched files are not shown at all, so I cannot distinguish these.
- **Whether the ~60 globals it reads are declared before it runs, and with what declaration.** If any of
  `quickOpen`, `quickInput`, `quickResults`, `treeFocusIndex`, `lastShiftAt`, `lastShiftSide`, `diffCursor`,
  `viewerCursor`, `selectionAnchor`, `sourceByPath`, `sourceTabs`, `quickItems`, `usageItems`, `quickActive`,
  `usageActive`, `REVIEW_LAZY_LOAD` or `watchEnabled` is a `let`/`const` in a file concatenated *after* this
  one, the whole file throws at load; if `lastShiftAt` is not initialized the first `now - lastShiftAt < 300`
  comparison is `NaN`-false, which is harmless but unverified. No symbol index, no go-to-declaration, no
  diagnostics — I could not look.
- **Whether the referenced functions exist at all.** `isDockFocused`, `toggleDockMaximized`, `openMergedView`,
  `openMemoView`, `toggleMergedRail`, `syncRail`, `gotoNextUnviewedFile`, `currentFileSignature`,
  `firstHunkForPath`, `moveSourceWord`, `moveDiffWord`, `runHttpAtCaret`, `goToSymbolFromDiff` are called and
  defined nowhere here. The comment on line 4 says the merged/memo panels "are now docked (inline), not
  overlays", which implies a sibling change I cannot see.
- **Whether `isDiffCodeRow` rejects the empty placeholder row** that a side-by-side diff puts opposite an
  added or deleted line. Risk 1's severity turns entirely on that, and the function is not here.
- **Whether `sourceByPath` holds an entry before the source blob is fetched** under `REVIEW_LAZY_LOAD` (keys
  with lazy content vs. a map that is simply empty). Risk 4 turns on that, and so does line 213's
  `lineEdgeFile.embedded` test, whose `false` branch silently does nothing after `preventDefault()`.
- **Whether `#diff2html-container` survives a watch-tick re-render as the same element.** `setupDiffCaret`
  runs exactly once at load and `ensureDiffCursor()` with it; if the live update replaces the container rather
  than its contents, the diff caret's click handler and the paste/drop guards die after the first update —
  the file's own comment on line 316 warns about this class of bug for `links` but only the panel handlers
  were made delegated.
- **What the previous keymap did.** No base revision, no branch, no commit message, no PR description, no
  blame — so I cannot say which of these chords are new, which moved here unchanged, and which were dropped
  on the way. Nothing in this file handles `Escape` except the lightbox, and I cannot tell whether that is a
  deliberate division or a loss.
- **Whether an application menu already claims these chords.** In a desktop shell, a menu accelerator for
  `Cmd+1`/`Cmd+0`, `Cmd+Shift+N`, `Cmd+Shift+F`, `Cmd+E` or `Cmd+[`/`]` would consume the key before this
  page ever sees it, and some of these look exactly like standard menu items. There is no menu definition
  here and no way to run the app.
- **Anything requiring execution.** No test run, no diagnostics, no screen. I could not check that
  `applyI18n()` running *before* `populateHttpEnvSelect()` leaves that select's labels untranslated, that the
  `Cmd+1`→`openSourceFile`→`isDiffViewVisible` ordering the comment on line 44 depends on actually holds, or
  that `getComputedStyle(document.body).getPropertyValue('--rail-width')` resolves (it is read off `body`
  while the width it sets is written to `documentElement`; if it resolves empty the drag over-sizes the
  sidebar by the rail width).
