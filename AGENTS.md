# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project

`kakapo` is a small TypeScript CLI that opens a desktop diff reader for the repository it is run in. Its job
is to let a human read AI-generated changes: a real diff, language-server navigation, and review comments
that live beside the code.

It is not an agent, an orchestration layer, a terminal or a workspace manager. Run it from your own terminal,
in the repository you are working in. Keep the core simple, local, and reading-oriented. Treat AI tools as
producers of changes; kakapo is where a human reads those changes.

## Development

```bash
npm install
npm run build
npm run smoke
npm test
```

`intellij-plugin/` is a Gradle subproject: the same review, written from inside the IDE. It is not
part of `npm test` — `npm run idea:anchor` checks the one rule that decides whether it works, and
`npm run idea:build` produces the installable zip, and `npm run idea:publish` uploads it. Run those
through npm and not `gradle` directly: `scripts/gradle-with-bundled-jdk.mjs` hands Gradle the JDK 21
this repository already bundles for reading Java, because there is no system Java here and Gradle's
toolchain error names a missing installation rather than the missing JDK it was never given.

Runtime code lives in `src/`. Prefer plain Markdown and JSON artifacts so users can inspect and edit
everything. Do not introduce git worktree, terminal multiplexer, editor, or agent-specific requirements —
kakapo does not run agents, embed a terminal, or manage workspaces, and those were deliberately removed.

Two things invalidate a test run silently, because `test/menu-accelerators.test.mjs` spawns the real
Electron out of this same `node_modules`: driving the app while the suite runs (taking the app down takes
that test's app with it), and an `npm install` or a rebuild during a run. Suite first, then drive, or the
other way round — never at once, and a suite that was already running when the tree's dependencies changed
proves nothing.

## Scope

A request for a mockup is a request for a mockup. "시안", "mock this up", "show me what it would look like"
asks for a picture to judge, and the judging is the deliverable — building the thing, opening a pull request
and merging it answers a question nobody asked and spends the decision before the user makes it. Agreeing
with a direction is not agreeing to build it: "그래프 시안으로 가자" picked one of three sketches and was read
as approval to implement, which is the same mistake made twice on one feature. A mockup round narrows to a
direction; the next round is more mockups inside it. Nothing but the user saying to build it is approval to
build it.

One picture is not a mockup round. A round is several, because judging means choosing, and a single sketch
leaves nothing to choose between — the ask that followed the first round was "한 4개 정도 보고서 선택하고
싶은데". Offer alternatives that differ in what they cost the reader, not in their styling, and say what each
gives up.

Nothing in this repository can check any of that. It is read off the user's words, not off the tree, which
is why it is written here.

## Quality bar

Every behaviour change should include a focused implementation, a smoke test or command-level verification,
and documentation updates when CLI behaviour changes.

A revert is a behaviour change too, and the READMEs are where it gets forgotten. `usageFiltering.imports`
was flipped to `false`, both READMEs were taught to say "imports start hidden", the default was put back to
`true` when it broke twelve usage tests, and the sentences shipped anyway — describing, for a release, a
default the code does not have. Whatever a change taught the docs to say, the revert unteaches in the same
commit. A claim about a default is prose; `test/doc-citations.test.mjs` can tell you a name has rotted, and
that a cited line no longer holds the name beside it, but not that a sentence about behaviour has.

## A probe that reports an absence has to show a presence first

Six times the app was blamed for a probe's own bug: `answer.targets` is always `[]` because the field is
`locations`; `findSymbolDefinition` only scans files the renderer has materialised, so an unopened file has
no symbols at all; `pgrep -f dist/app-main` matched the probe's own shell; a caret left on prose makes ⌘B,
F1 and ⌘U all decline silently; and a reader written as `keys:\s*\[([^\]]*)\]` cannot hold the `]` inside
`"⌥]"`, so two real chords were reported missing from both READMEs. Every one would have died instantly
against a case whose answer was already known, and none was given one.

So state the known-present case in the probe and check it before believing any absence, and when the fact
has an owner in `src/`, import that owner rather than parsing it. Every checking test added since is built
that way, and reverting the reader's own eyes is what caught two bugs in `test/doc-citations.test.mjs` while
it was being written.

## Measured against IntelliJ, not against itself

`npm run review:smoke` asks whether a reading feature still works and `npm run review:bench` asks what it
costs the reader: how much of a change a half-hour budget reaches under each reading order, and whether a
defect this repository actually shipped was inside it. The first can be green while the second says the
order is no better than the alphabet, which is the whole reason the second exists.

`npm run nav:smoke` asks whether a key still works; `npm run nav:matrix` asks whether it still does what
IntelliJ does, and prints the two answers side by side. The second exists because the first cannot see the
defect this repo paid for: ⌘B worked for a year and showed the usages popup on a reference, which IntelliJ
never does. Change anything about go-to-declaration, usages, implementations, the type hierarchy or library
targets and run the matrix — and when a row's expectation changes, re-read it out of the installed IDE (the
header of `scripts/navigation-matrix.mjs` has the decompile command) rather than editing the expectation to
match what the code now does. The same holds for the stack-trace oracle and the shipped colour schemes:
`npm run stack:oracle` and `docs/intellij/README.md` re-extract from the installed IDE, and a fixture is
never hand-edited.

## Rules, and what enforces them

Nothing below needs to be remembered. Each row fails by name when it is broken, so the rule is the check.

| Rule | Enforced by |
| --- | --- |
| No `[skip ci]` commit reaches a branch — a squash merge collects every subject and mutes the release | `no-skip-ci-on-the-branch` in `.github/workflows/test.yml` |
| A keyboard shortcut is a row in `src/shortcuts.ts` and nothing else — it resolves to an action, the keypress runs it, the Settings sheet renders it, a control's key hint comes from it, and both locales label it | `test/shortcut-registry.test.mjs`, `test/i18n-parity.test.mjs` |
| A chord the application menu holds never reaches the page, and a `fixed` row names a chord the menu really has | `test/menu-accelerators.test.mjs` (macOS only; Linux CI skips it) |
| A panel declares that it is up and never holds the menu's accelerators itself; the one holder hands them back while a caret is in a field, because ⌘V belongs to the Edit menu and to nothing in the page | `test/menu-chord-claims.test.mjs`, `.claude/skills/verify-kakapo/dock-paste.mjs` |
| A chord in a README table is one `src/shortcuts.ts` declares | `test/readme-chords.test.mjs` |
| The CLI's commands and options are one table, advertised and read in both directions | `test/cli-surface.test.mjs`, `test/cli-args.test.mjs` |
| What only the first window may have is blanked for later windows and assigned to the first | `test/launch-options.test.mjs` |
| The regex guess behind ⌘B is spelled once, not once per process | `test/declaration-heuristics.test.mjs` |
| That guess tells a declaration from a call, and the renderer's copy of the question agrees | `test/heuristic-declarations.test.mjs`, `test/guessed-peek-refresh.test.mjs` |
| A semantic token survives all four places it can be lost, and no two kinds paint the same | `test/semantic-tokens.test.mjs` |
| The diff layers both painters instead of choosing one, keeping its own word-level marks | `test/semantic-diff.test.mjs` |
| Every IntelliJ platform colour key is mapped to a class or refused in writing | `test/intellij-parity.test.mjs` |
| A fact the whole viewer asks about has exactly one reader, and a column maps through one walker | `test/viewer-slices.test.mjs` |
| No slice reads a `let`/`const` a later slice declares | `test/viewer-slices.test.mjs` |
| Nothing the bundle runs while loading reaches a binding declared below it, inside a slice or across them | `test/viewer-slices.test.mjs` |
| `VIEWER_SLICES` names every file in `src/viewer`, and that array is the load order | `scripts/copy-viewer-assets.mjs` throws during the build |
| A sandboxed preload imports only what a sandboxed preload is given | `test/app-boundaries.test.mjs` |
| What may be previewed is one table the bundler injects, and a picture git found a text diff for keeps it | `test/media-preview.test.mjs` |
| A language-server cache declares a scope per family with the measurement that chose it | `test/server-cache.test.mjs` |
| The sweep can actually fire, survives Go's read-only modules, and spends its bound across families | `test/server-cache.test.mjs` |
| An analysis survives a worktree switch because the symbol index is keyed by content | `test/symbol-cache-worktrees.test.mjs` |
| A server's own index never lands inside the repository being read | `test/server-cache.test.mjs`, `.claude/skills/verify-kakapo/clangd-index-hidden.mjs` |
| The installer's download cache keeps exactly the archives the pins name | `test/install-cache-prune.test.mjs` |
| A stack frame is read by the pinned reader order, against the real IntelliJ parser and real crashes | `test/stack-trace.test.mjs` |
| Every document the repository tracks names paths and symbols the tree has, and a cited line still holds the name the prose put beside it | `test/doc-citations.test.mjs` |
| The compare menu always ticks the row describing the diff the window is built from | `.claude/skills/formal-compare-mode` |
| Chrome text never breaks inside a word and never overflows its box, at 1440 and at 900, in both locales | `npm run ui:text` |
| A column that grows widens its own pane's gutter and moves nothing else — measured as geometry, because jsdom lays nothing out | `.claude/skills/verify-kakapo/blame-layout.mjs` |
| A served index equals a scanned one, and an edited worktree is never served stale text | `npm run index:bench` |
| A shared cache still answers from the text in front of it | `npm run cache:bench` |
| A caret-anchored popup closes when the code under it scrolls, and not when its own list does | `test/peek-popup.test.mjs` |
| The reading order ranks a changed file by a reach the tree can refute, counts a deletion only where nothing replaced it, and measures against test files rather than listing them | `test/reading-order.test.mjs`, `.claude/skills/verify-kakapo/reading-order.mjs` |
| A caret handed in beside a symbol name lands on that name, so a question asked at a declaration's start column is still answered | `test/call-graph.test.mjs` |
| A guess is withdrawn once a language server has a real answer | `test/guessed-peek-refresh.test.mjs` |
| Two engines answering a usage list agree about the declaration | `test/find-usages.test.mjs` |
| A stack trace resolves against the whole project, not against the review's changed files | `test/stack-trace.test.mjs`, `npm run ui:text` |
| A pull request is fetched into this checkout, merge base and all, and a fork needs no branch here | `test/github-pr.test.mjs` |
| No application state is ever written inside a reviewed project | `test/workspace-data.test.mjs` |
| A runtime dependency is declared with the review reason it is there, and a bundled server is pinned | `test/runtime-dependencies.test.mjs` |
| A stack row says whose sentence each text is, so the audit measures ours and not the reader's crash | `test/measured-chrome-text.test.mjs` |
| A bench removes the scratch directory it made — on a throw and on `SIGTERM` — and never the caller's | `test/scratch-dir.test.mjs` |
| A change works in the real app, not only in jsdom | `.claude/skills/verify-kakapo` |
| A plugin release's notes are written for that release, and publishing finds its own token | `test/intellij-plugin-shares-the-review.test.mjs` |
| A review written in kakapo is marked when the file is opened, not only inside the Diff window | `test/intellij-plugin-shares-the-review.test.mjs` |
| The plugin works in the IDE a user installs, loaded from the zip the Marketplace serves | `.claude/skills/verify-kakapo-idea` |
| A chord the plugin declares is not one IntelliJ already spends, compared by the chord and not its spelling | `test/idea-plugin-chords.test.mjs` |
| A chord spelled into the plugin's own UI text is one the plugin declares | `test/idea-plugin-chords.test.mjs` |
| No file in `test/` needs a JDK or Gradle, because CI has neither and a skip would be a green gate | `test/idea-plugin-store.test.mjs` |
| The review format and the git directory are plain Kotlin, and are run rather than read | `npm run idea:review` |
| A record the plugin writes is one kakapo's own reader understands, round-tripped and not described | `npm run idea:review` |
| Archiving or editing a record keeps the fields this plugin never modelled | `npm run idea:review` |
| Every state a comment can be in is a list somebody can open, so none is written and then unfindable | `npm run idea:review` |
| A comment's gutter mark is the way back to it, and the card has one opener for writing and re-reading | `test/idea-plugin-store.test.mjs` |
| A control the card draws is clicked rather than described, so Edit, Delete and the gutter mark are answered by the plugin and not only by the store underneath | `.claude/skills/verify-kakapo-idea` |
| A seeded defect is one a fix really took away, and no case is dropped by a bug in the deriver | `test/seeded-corpus.test.mjs`, `npm run seed:corpus` |
| What a reader looked at is counted in row space, and a hunk scrolled past is told from one never reached | `test/attention-telemetry.test.mjs` |
| A reading order is measured against a reader's half-hour budget and a known defect, not against itself | `npm run review:bench` |
| A reading protocol's regions are a file somebody can read, and the code that detects them agrees with it | `test/reading-protocol.test.mjs` |
| A report scored against a corpus reads that corpus's own window rows, because the narrowed run's rows are close enough to the narrowing to flatter it | `test/reading-protocol.test.mjs` |
| A script that prints its answer and then exits flushes first, and every other `process.exit` is named with the reason it need not | `test/script-exit.test.mjs` |
| An answer about what a change might break is scored against that change's own account and the bug that followed | `test/break-oracle.test.mjs` |
| A ceiling measured off commit messages is only read where the message written about the defect fires the same detector | `test/break-oracle.test.mjs` |
| A diff that escapes the reading order stays named as a hiding place until somebody closes it deliberately | `test/escaping-diffs.test.mjs`, `npm run escape:corpus` |
| A server that sees no caller inside its own project is not this window saying nothing calls it | `.claude/skills/verify-kakapo/reach-answer.mjs` |
| One viewed tick takes a file's whole body off the screen and out of F7's reach, except while the reader is still standing in it | `.claude/skills/verify-kakapo/viewed-mark.mjs` |
| The reading keys are pressed on a real pull request fetched from GitHub, because a fixture of six files cannot ask whether they still work on the change they were built for | `.claude/skills/verify-kakapo/pr-keyboard-review.mjs` |

`.claude/skills/verify-kakapo-idea` answers for the plugin what `verify-kakapo` answers for the app, and it
installs `intellij-plugin/build/distributions/*.zip` rather than Gradle's `idea-sandbox`: the sandbox carries
jars the distribution does not, so a run against it can pass while the zip a user downloads cannot load.

Several of those are not part of `npm test` and have to be run deliberately: `npm run ui:text`, because jsdom
lays nothing out and every width is zero; the three benches, because they open real repositories, and
`npm run review:bench` also drives the real app against the seeded-defect corpus; `npm run seed:corpus`,
because it builds 55 throwaway repositories out of this history; the two skills, because they drive the real
app and a model checker; and `npm run idea:review`, because the plugin's Kotlin needs a JDK and Gradle that
CI does not have. That last one is why the round trip is a command and not
a test file: put in `test/`, it fails on CI, and the only way to make it pass there is a skip, which is a gate
that is green for the wrong reason. A Korean string is routinely half again as long as its English twin, so
a toolbar measured only in English was not measured.

The `pr-*` scripts in `verify-kakapo` are deliberate for a further reason: they clone this checkout, point
`origin` at GitHub and fetch a pull request into it, so they need the network, `gh`, and a pull request that
is still there. The one exception is `pr-first-screen.mjs` in its `plain` mode, which clones locally and
edits a file — the cheap control has to stay available when the expensive run is not, or it is not a
control. Nothing about them belongs in `npm test`, and a run that cannot reach GitHub fails in the fetch
rather than inside a check about a keyboard. They take the link as an argument; `gh` is asked what the pull request is
based on (or `KAKAPO_PR_BASE` names it), and git is asked how many files that base makes the change, so no
number is written into them. What a given link can
answer still depends on the link: a pull request with no outsized file cannot catch a reading order out on
size, and the scripts say so and skip rather than fail.

## What the tools do that we cannot change

- clangd writes `.cache/clangd/index` into the root of the repository being read. `--background-index` is on
  in the bundled build and nothing in `--help-list` moves the directory, so the path is declared in
  `SERVER_CACHE_INSIDE_PROJECT` and refused on the way into the diff. A sibling worktree still indexes
  C and C++ from nothing.
- Go writes every extracted module read-only, so removing its cache needs the tree made writable first, the
  way `go clean` does. A half-deleted tree has a fresh mtime and is never stale again.
- macOS clears the temporary directory at boot, and `dirhelper`'s own policy does not descend into these
  subdirectories, so an age window longer than an uptime is a sweep that cannot fire.
- typescript-language-server's legend is twelve names and not one of them is `keyword`, `string`, `comment`
  or `number`, which is why a view that treats semantic tokens as the whole answer paints `const` and every
  string literal plain.
- jdtls needs `classFileContentsSupport` declared or a class-file target comes back as an empty array.
- A server may answer `documentSymbol` in the legacy `SymbolInformation` shape, which has no
  `selectionRange`: the column it reports is where the declaration starts, not where the name is.
  typescript-language-server does. A position request made at that column answers nothing, and nothing
  reads as "no callers" rather than as a question nobody could place, so `symbolContext` moves a caret
  handed in beside a symbol name onto that name.
- The diff's left side is the base revision and no server can be pointed at it, so it is painted only where
  its text equals its twin on the right.

## Where a measurement is recorded

A number in this repository lives next to the assertion that would fail without it, not here.
`test/server-cache.test.mjs` carries the timing that chose every cache scope, `test/install-cache-prune.test.mjs`
the reason a table must be read, and the fixtures under `test/fixtures` carry what a real IntelliJ, a real
crash and a real server legend answered. Refresh a fixture with the script that captured it
(`npm run stack:oracle`, `npm run stack:samples`, `npm run lsp:legends`) rather than editing it, because a
legend that grew a name is how the first missing row went missing.
