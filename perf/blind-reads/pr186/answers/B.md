# Reader B — pr186

## 1. What this change does

This adds `src/viewer/05-keymap.js`, 470 new lines and nothing removed. It is the input layer of a
desktop-style diff/source reader that runs in a page: one global `keydown` handler, then the mouse wiring,
then the page's boot sequence. Nothing in it is a function other code calls — the whole file is top-level
statements that run once at load, so its name (`05-`) and its position in the load order are part of its
behaviour.

The keyboard half (lines 8–283) is a single long `if`-chain on `document`, and its order *is* the policy:

- Modal owners first. If quick-open or the usages popup is up, `handleQuickOpenKey` / `handleUsagesKey` get
  first refusal (9–15).
- Three dock chords sit deliberately **above** the focus guard so they work from inside a dock panel:
  Cmd/Ctrl+Shift+`'` maximizes the dock, Cmd/Ctrl+`/` and `.` open the two merged views, Cmd/Ctrl+Shift+N
  toggles the memo (22–36). These match `event.code` so a non-US layout or an IME cannot swallow them.
- Then the guard: `isFloatingModalOpen()` (1–7, 40) stands every remaining shortcut down while the settings
  overlay is open **or** while a docked merged/memo panel owns focus, so typing and ▲▼ inside a panel are not
  hijacked.
- Below it, the reading shortcuts: Cmd+1/Cmd+0 switch sidebar tab (Cmd+1 first re-opens the diff's current
  file as source so it doesn't land on a stale pane), Tab/Shift+Tab move a logical cursor between sidebar
  tree and content pane (Shift+Tab flips old/new side inside the diff instead), bare `?`/`>` open the
  question / change-request composer, bare `<` toggles "viewed" for the current file and auto-advances to the
  next unviewed change, Alt+←/→ is word-wise caret motion, PageUp/Down scrolls explicitly (the comment says
  there is no focusable scroller and the diff's horizontal scrollport eats vertical wheel), double-Shift opens
  quick-open, Cmd+Shift+F / Cmd+E open it scoped, Cmd+Enter runs an HTTP request at the caret, Cmd+↓ and
  Cmd+B go to a symbol, Cmd+←/→ go to line start/end and at the edge cross panes in the diff, Cmd+[ / ] walk
  position history (Cmd+Shift+[ / ] cycles source tabs), F7 steps changes and from the source view enters the
  diff at that file's own hunk unless the file is already viewed.
- Three bits of bookkeeping are load-bearing in that order: the pending double-Shift is cancelled by any
  non-Shift key (150) *before* the caret handlers, which swallow arrows; the tree handler runs only when
  `treeFocusIndex >= 0` and the two caret handlers only when it is `< 0`; the double-Shift arming code sits
  *after* all three.

The mouse half (285–373) is mostly delegation, and the comments say why: the diff is re-rendered in place on
every watch tick, so per-element listeners would be lost on the new nodes — `#changes-panel`, `#files-panel`,
`#usages-results` and the activity rail all listen on a stable ancestor and `closest()` their way back.
Escape-for-lightbox is registered in the capture phase so it beats the main handler.

The tail (375–469) is the boot sequence: `applyI18n()`, the HTTP env select, the symbol index unless
`REVIEW_LAZY_LOAD`, `restoreUiState()` and a fallback that picks a landing view (hash hunk, else a default
source file if there is no diff, else the diff for big repos), tree folds, rail sync, a 1.5s live-update
poller for the non-Electron case only, `beforeunload` save, then three IIFEs: drop the boot overlay after two
rAFs, wire sidebar resizing with a persisted width, and set up the diff caret (mark the container read-only,
block typing/paste/drop except inside `.mc-comment-row`, click-to-place-caret, `ensureDiffCursor()`).

For the merger: this is a keymap and a boot script in one file, and it is almost all policy expressed as
ordering. It is unusually well commented — most branches say why they are where they are — and that is the
only reason a cold read of it is possible at all.

## 2. What might break

1. **`src/viewer/05-keymap.js`, the Cmd/Ctrl+←/→ source-view branch (210–222).** It calls
   `event.preventDefault()` at 211, then does nothing at all unless `sourceByPath.get(viewerCursor.path)`
   exists *and* has `.embedded` truthy; the `return` at 221 is outside that `if`. So for any file whose
   content is not embedded — line 377's comment says lazy load defers "the (large) source blob", which is
   exactly the big-repo path — Cmd+← / Cmd+→ is a dead key in the source view: no caret motion, no fallback,
   no browser default, no message. Same branch, second problem: when it *does* work it does
   `lineEdgeFile.content.split(/\r?\n/)` on every keypress to measure one line's length, so holding Cmd+→ in a
   large file re-splits the whole file per repeat. What you'd see: Cmd+← does nothing on one repo and works on
   another, with no visible difference between them; and on a very large file, a stutter on each press.

2. **Same file, the `<` viewed-toggle branch (106–127) versus the Cmd+1 branch (48–51).** Both need "which
   file am I looking at" and they answer it differently. Cmd+1 prefers `diffCursor.path` and falls back to the
   trimmed `textContent` of `.d2h-file-name`; `<` never consults `diffCursor` at all — it uses
   `diffActiveWrapper()`'s `.d2h-file-name` text. Two failure modes follow. (a) That element's text is a
   title, not a path: for a renamed file a side-by-side diff puts the old and new name in it, so `vp` is not a
   path. `<` then fails the `currentFileSignature(vp)` test and silently does nothing (no `preventDefault`,
   the key falls through), or worse records "viewed" under a key no other reader will match; Cmd+1's
   `sourceByPath.has(dpath1)` is false, so it skips `openSourceFile` but still runs `setTab('files')` and
   `focusOpenFileInTree()` — which is precisely the "stale pane" the comment at 44–46 says it exists to
   prevent. (b) When the active wrapper is not the caret's file (scrolled away from where the cursor is), `<`
   marks the *other* file viewed and then `gotoNextUnviewedFile` jumps away from it. What you'd see: pressing
   `<` does nothing on a renamed file, or ticks the wrong file as reviewed and jumps somewhere unrelated;
   Cmd+1 from the diff flips the sidebar to Files while the content pane stays on the diff.

3. **Same file, the boot tail (375–469), and specifically `localStorage.getItem` at 414.** The whole tail is
   unguarded top-level statements in load order, and the only `try` in the file is around the `setItem` at
   436 — the `getItem` at 414 is bare, although it is the call that throws when storage is unavailable or
   blocked. If it throws, `setupSidebarResize` dies and takes the *next* IIFE with it, so
   `setupDiffCaret` (440–469) never runs: the container is never marked read-only, nothing blocks typing in
   the diff, click-to-place-caret is never wired, and `ensureDiffCursor()` never runs. Same shape earlier:
   anything that throws between 375 and 396 (`applyI18n`, `restoreUiState`, the landing-view fallback) happens
   *before* the IIFE at 399 that removes `#boot-overlay`, so the failure mode is the spinner staying on screen
   forever with a dead app behind it. What you'd see: either "clicking a diff line doesn't move the cursor and
   the arrow keys do nothing" with everything else fine, or a permanent boot spinner — in both cases with the
   real cause only in the console.

4. **Same file, `setupDiffCaret` (440–469) versus its own file's delegation rule (316–318).** The listeners
   it adds are delegated on `container` and survive a re-render, but the per-node work is one-shot: the
   `aria-readonly` at 446 and the `contenteditable="false"` loop at 447 are applied to the nodes that exist at
   load, and `ensureDiffCursor()` at 468 runs once. The file states twice that the diff is replaced in place
   on every watch tick, which is why everything else here is delegated. So after the first live update the new
   line-number cells have neither attribute. What you'd see: after the files change on disk and the diff
   refreshes, line numbers become selectable/editable again and a native caret can appear next to the JS
   one — the double blinking cursor the comment at 443–445 exists to prevent — but only after a refresh, never
   on a fresh load, which makes it look intermittent.

5. **Same file, the two dock chords at 22–31 contradict the comment at 17–20.** The comment says these stand
   down while settings is up, but the Cmd/Ctrl+Shift+`'` branch at 22 never tests `settingsUp` (computed at
   21 and used only by the other two), so it maximizes the dock behind the open settings overlay. And the
   merged-view branch at 27 omits `event.shiftKey` entirely while its comment calls the chord
   "Cmd/Ctrl+Shift+/ and +.", so plain **Cmd+.** and **Cmd+/** are claimed and `preventDefault`ed too. What
   you'd see: the panel behind Settings jumping when you press Cmd+Shift+'; and Cmd+. (a cancel chord
   elsewhere on macOS) opening the change-request view instead of doing nothing.

## 3. What you could not determine

- **Whether this file can run at all, and in what order.** It uses roughly sixty identifiers it does not
  define (`quickOpen`, `quickInput`, `quickResults`, `diffCursor`, `viewerCursor`, `sourceByPath`,
  `sourceTabs`, `treeFocusIndex`, `lastShiftAt`, `lastShiftSide`, `selectionAnchor`, `quickItems`,
  `usageItems`, `REVIEW_LAZY_LOAD`, `watchEnabled`, and every `setTab`/`openSourceFile`/`setDiffCursor`-class
  function). Nothing here shows how it is loaded — module with no imports, or one slice of a concatenated
  bundle — and nothing shows whether those names are `var`, `let` or `const` in an earlier or a *later* slice.
  That single fact decides whether the file executes or throws a `ReferenceError` on its first statement, and
  `?.` does not protect against an undeclared name. I could not look up a single declaration.
- **Whether a second global `keydown` listener already exists.** The diff is +470/−0 and no sibling file is
  shown, so I cannot tell whether this is an extraction of existing code or new behaviour. If an older handler
  survives, every chord here fires twice (Cmd+B jumping two hops, `<` toggling viewed back to unviewed) and
  nothing in this material would reveal it. For the same reason I have no base revision to compare any
  individual branch against.
- **Whether `handleTreeKey` / `handleSourceCaretKey` / `handleDiffCaretKey` return true for a bare `Shift`.**
  They are called at 151–153, before the double-Shift arming at 155, and a bare Shift passes their
  no-modifier tests. If any of them claims it, double-Shift quick-open never arms in that view. I cannot read
  those functions.
- **Whether `sourceByPath` entries are normally `embedded`**, what sets `REVIEW_LAZY_LOAD`, and what
  `currentFileSignature` returns for a file with no diff — all three decide how often risk 1 and risk 2 are
  actually hit.
- **Whether any editing surface is `contenteditable` rather than `INPUT`/`TEXTAREA`/`SELECT`.** The
  "am I typing?" test is spelled out five times (67, 97, 108, 132, 203, 255) and every copy lists only those
  three tag names. Line 447 explicitly sets `contenteditable="false"` on cells and line 457 exempts
  `.mc-comment-row`, which suggests something nearby *is* editable. If a comment box or the memo is a
  contenteditable div rather than a textarea, then Tab, `?`, `>`, `<`, Cmd+B and Cmd+[ are all hijacked while
  the user is typing in it. I could not find out which it is, which is why this is not in my top five.
- **Whether `--rail-width` resolves on `document.body`** (427). Custom properties inherit, so it probably
  does — but the `|| 0` makes the failure silent and re-introduces exactly the over-sizing the comment at
  425–426 was written to prevent. I cannot see the stylesheet to know where the variable is declared, nor
  whether the width restored at 415 is clamped anywhere to the 180–640 range enforced at 428.
- **Whether `isSourceViewerVisible()` means the same thing as the inline
  `!sourceViewer.classList.contains('hidden')`** used only in the F7 branch (270). Every other branch uses the
  helper; if the helper also requires the diff to be hidden, F7 takes the source path in a state no other
  branch considers "source view".
- **Whether the application menu holds any of these accelerators.** Cmd+1, Cmd+0, Cmd+E, Cmd+Shift+N and
  Cmd+. are all plausible menu items in a desktop shell, and a menu takes the key before the page sees it. No
  menu definition is in this material.
- **What `gotoNextUnviewedFile` and `handleSourceCopy` do.** The first decides whether `<` pressed in the
  source view throws the reader into a different file's diff (123). The second is registered as a global
  `copy` handler at 373 with no guard on the event's origin, so whether Cmd+C inside a comment box or the memo
  panel gets the source table's clipboard text instead of the selection depends entirely on code I cannot
  read.
- **Nothing was run.** No diagnostics, no tests, no app. Every statement above is read off these 470 lines,
  not observed.
