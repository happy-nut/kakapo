# Reader A — pr186-budget

## 1. What this change does

This is one file, `src/viewer/05-keymap.js`, and the badge says `+470` with no deletions, so as far as I can
tell the file arrives whole: the 150 lines I was given are numbered from 1 and the first of them is a
function declaration, so I am reading the top of a new (or wholly rewritten) slice. What it contains is the
viewer's single global `keydown` listener — one `document.addEventListener('keydown', ...)` that is the whole
keyboard map for the review window, written as an ordered chain of guarded branches rather than a table.

The order is the design, and it is worth stating plainly to whoever merges it, because the order is where the
behaviour lives:

1. Two modal delegations first: if `#quick-open` is not hidden, `handleQuickOpenKey` gets the event and may
   consume it; same for `#usages` via `handleUsagesKey`.
2. Then a block of dock chords that deliberately fire **regardless of focus**, sitting above the focus guard
   so they work from inside a dock panel: `Cmd/Ctrl+Shift+'` → `toggleDockMaximized()`, `Cmd/Ctrl+(Shift+)/`
   and `.` → `openMergedView('q'|'c')`, `Cmd/Ctrl+Shift+N` → `openMemoView()`. These match on `event.code`
   on purpose, so an IME or a non-US layout cannot swallow the combo. Two of the three stand down while the
   settings overlay is up, via a locally recomputed `settingsUp`.
3. The focus guard: `isFloatingModalOpen()` returns true if `#settings-modal` is visible, else whatever
   `isDockFocused()` says, and everything after this point returns early when it is true. The comment is
   explicit that the merged/memo panels are no longer overlays but are still allowed to stand the global map
   down while they own focus.
4. Below the guard, the global navigation: `Cmd+1` (go to the source view of the file you are looking at,
   switch the sidebar to `files`, focus it in the tree — capturing the path *before* `openSourceFile` flips
   the view), `Cmd+0` (switch to `changes`), `Tab`/`Shift+Tab` as a horizontal cursor between sidebar tree
   and content pane (with `Shift+Tab` in the diff view repurposed to flip the caret between the old and new
   panes instead), `?`/`>` to open the review composer for a question or a change request, `<` to toggle
   "viewed" for the current file and auto-advance to the next unviewed one, `Alt+Left/Right` for word-wise
   caret movement in either view, and `PageUp`/`PageDown` as an explicit scroll of `#diff2html-container` or
   `#source-body` because neither has a focusable scroller.
5. Last in the region I can see: a one-line cancel for a pending double-`Shift` quick-open — any non-`Shift`
   key zeroes `lastShiftAt`/`lastShiftSide`.

So: no new UI, no data model. It is review-flow keyboard plumbing, and several of the comments read as
carried-over fixes rather than new features (the path captured before the view flips, the dock chords hoisted
above the guard, the double-`Shift` cancel, `event.code` instead of `event.key` for the dock block). 320 of
the 470 lines are below my budget, and `handleTreeKey` — referenced by the PageUp/PageDown comment — is among
them, so this is the top of the chain and not all of it.

## 2. What might break

1. **Bare `Cmd+/` and `Cmd+.` are captured by the merged-view branch** (`05-keymap.js`, the global `keydown`
   listener, the `event.code === 'Slash' || event.code === 'Period'` branch at shown line 27). Its own comment
   two lines above says "Cmd/Ctrl+Shift+/ and +. open the merged views", and both of its sibling branches test
   `event.shiftKey` — this one does not. It also sits above the focus guard and calls `preventDefault()`, with
   no check on `document.activeElement`. What someone would see: pressing `Cmd+/` (comment-toggle muscle
   memory) or `Cmd+.` (the macOS cancel gesture) anywhere in the window, *including while typing in a field or
   a dock panel*, snaps them into the merged question/change-request view and eats the keystroke. The same
   block has the mirror-image slip: the `Cmd+Shift+'` branch at line 22 omits the `!settingsUp` gate the
   comment claims for all three, so maximizing the dock still fires while the settings overlay is up.

2. **The double-`Shift` cancel at line 150 is unreachable from a dozen earlier `return`s, so the bug it was
   written to fix survives for every key the map actually handles** (`05-keymap.js`, the final
   `if (event.key !== 'Shift') { lastShiftAt = 0; lastShiftSide = 0; }`). The comment says "Reset BEFORE the
   caret handlers below (they swallow arrows)", but the reset is placed after the quick-open delegation, the
   usages delegation, all three dock chords, the `isFloatingModalOpen()` guard, `Cmd+1`, `Cmd+0`, `Tab`,
   `?`/`>`, `<`, `Alt+Arrow` and `PageUp/PageDown` — each of which returns first. What someone would see: hold
   `Shift` and press `Tab` (a chord this very file defines), then tap `Shift` again, and the quick-open search
   pops up uninvited. Worse while a dock panel holds focus: the guard at line 40 returns before the reset on
   *every* keystroke, so the stale shift timestamp is never cleared at all and the search can fire on an
   arbitrary key after any typing in the memo or merged panel. The same early return also means `Cmd+1`,
   `Cmd+0`, `Tab`, `?`, `<`, `Alt+Arrow` and paging are all dead while a dock is focused, which the comment
   presents as intentional but is a much wider stand-down now that those panels are inline rather than
   overlays.

3. **`Shift+Tab` in the diff view is swallowed on added and deleted lines, with no fallback** (`05-keymap.js`,
   the `event.key === 'Tab'` branch, `if (event.shiftKey)` → `if (isDiffViewVisible() && diffCursor)`, shown
   lines 73-79). The `return` is unconditional inside that block, but `setDiffCursor` only runs when
   `isDiffCodeRow(tabRow)` is true — and `tabRow` is the *mirror* row on the opposite side, which for an added
   line or a deleted line is filler, not a code row. What someone would see: with the caret on any `+` or `-`
   line — most of a diff — `Shift+Tab` does nothing at all: it neither flips to the other pane nor falls
   through to `focusTree(...)`, so the documented way back to the sidebar is unreachable from exactly the rows
   a reviewer spends their time on. It appears to work on context lines, which is how it would pass a casual
   check.

4. **Both file-identity reads derive a path from the rendered `.d2h-file-name` label** (`05-keymap.js`, the
   `Cmd+1` branch's `dpath1` at lines 48-51, and the `<` branch's `vp` at lines 111-116). A path read out of a
   diff header is not a path: for a rename that element carries both names, and for a file the source index has
   not materialised `sourceByPath.has(dpath1)` is false. In the `Cmd+1` branch the `openSourceFile` call is
   guarded but `setTab('files'); focusOpenFileInTree();` are not, so the miss is silent. What someone would
   see: `Cmd+1` on a renamed, deleted or binary file switches the sidebar tab and jumps the tree to some
   previously-opened file while the content pane still shows the diff — precisely the "stale/blank source pane"
   the comment says it is avoiding — and `<` on the same file quietly refuses to mark it viewed, because
   `currentFileSignature(vp)` cannot resolve the label either. Note the window's own reading order picked
   `dpath1` as this change's reachable symbol ("3 of 6 callers outside this change"), so this idiom is repeated
   beyond the two copies I can see.

5. **`if (!quickOpen?.classList.contains('hidden'))` treats a missing element as an open one**
   (`05-keymap.js`, the first branch of the listener, shown line 9). Optional chaining makes the whole
   expression `undefined` when `quickOpen` is nullish, and `!undefined` is `true`, so the branch is entered and
   `handleQuickOpenKey(event)` runs on every keystroke. Two lines below, the usages guard is written correctly
   as `usagesBox && !usagesBox.classList.contains('hidden')` — the asymmetry is the tell. What someone would
   see: in any window where `#quick-open` was never created, every key is offered to the quick-open handler
   first, and if it ever returns truthy the entire keyboard map is dead with no visible cause.

## 3. What I could not determine

- **Whether this file is new or a rewrite.** All 150 shown lines are additions numbered from 1 and the badge
  is `+470` with no deletions, which I read as a new file, but I was shown no new-file marker, no commit
  message and no branch. If it is instead a re-indentation or a move of an existing handler, most of what I
  called new behaviour is pre-existing and my ranking is wrong — the comment-versus-code mismatches in risk 1
  would then be old bugs this change merely relocates, which changes who should fix them and when.
- **Where `lastShiftAt`/`lastShiftSide` are set, and where the double-`Shift` trigger actually fires.** Both
  are below my 150 lines. I took the 300ms window and the "fired on nearly every other keystroke" symptom from
  the comment, not from code. If the trigger lives on `keyup`, or resets itself, risk 2 shrinks.
- **What `isDockFocused()` returns true for.** It is the entire focus guard and it is not in the shown region.
  I could not tell whether a caret in a dock's `contenteditable` counts, which also decides whether the
  `tagName`-only editable checks in the `?`/`>` and `<` branches (`INPUT`/`TEXTAREA`/`SELECT`, no
  `isContentEditable`) can be typed past.
- **Whether the application menu already owns these chords.** In a desktop shell a menu accelerator never
  reaches the page. If the menu holds `Cmd+Shift+'`, `Cmd+/`, `Cmd+.`, `Cmd+Shift+N` or `Cmd+0`, some of these
  branches are dead code rather than hazards, and risk 1 inverts from "steals a key" to "never fires". I had no
  run, no menu and no way to press a key.
- **Whether `sourceByPath` is keyed by the same string the diff header renders**, and what `openSourceFile`
  does with a key it does not have. Go-to-declaration and find-usages would have answered both in a keystroke;
  the material says I do not have them, so risk 4 is read off the shape of the code and not off the callee.
- **Whether `gotoNextUnviewedFile(vp)` leaves a caret anywhere valid on the last file.** The comment states it
  is a no-op when everything is viewed, and the preceding line says marking viewed hides the file's diff body,
  which together suggest a stranded caret on the final `<` — but `setFileViewed` and `gotoNextUnviewedFile`
  are both outside my budget, so I could not confirm it and did not rank it.
- **`handleTreeKey`, the diff/source caret handlers, and the remaining 320 lines.** Because this file is one
  long ordered chain, a later branch can be shadowed by an earlier `return` — that is the failure mode of this
  whole design — and I can only see the first third of the chain. Any chord declared below line 150 may be
  unreachable for a reason that is visible only when both halves are read together.
- **Whether these chords are declared anywhere else.** A keymap written as inline branches usually has a
  registry, a settings sheet or a README table listing the same chords; if one exists, risk 1 means the
  documented chord and the implemented chord disagree in two places, not one. Nothing in the material showed me
  a second declaration site.
- **Any verification at all.** The reading order says "no changed test names this file", and I could not run
  the suite, a compiler or the app. Every item above is read off 150 lines of text, which is not the same as
  having seen one of them happen.
- **The reading order's own reason.** It names `dpath1` — a function-local `var` — as the symbol with "3 of 6
  callers outside this change". I could not work out what that is counting for a local, so I could not use the
  reach signal for anything except noticing that the path-from-DOM idiom repeats.
