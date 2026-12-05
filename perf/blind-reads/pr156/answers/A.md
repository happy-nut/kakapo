# pr156 — reader A

## 1. What this change does

It adds a whole-project symbol index built with regexes, plus the viewer-side controller that turns a caret
into a query against it. Two new files, nothing removed.

`src/analysis-index.ts` runs in a Node process. `listProjectFiles` shells out to ripgrep (`--files --hidden
--no-messages -g '!.git/**'`), keeps paths whose extension is in `CODE_EXTENSIONS` (35 of them, including
`.json`/`.yaml`/`.toml`), drops anything `documentPath` calls documentation, and caps the list at
`MAX_INDEX_FILES` (30,000). `buildProjectIndex` reads those files 32 at a time, skipping any file over
`MAX_INDEX_FILE_BYTES` (1 MB) or containing a NUL, and yields to the event loop with `setImmediate` between
batches. `buildRegexSymbolIndex` then runs `maskNonCode` over each file — a hand-rolled lexer that overwrites
comments and string literals with spaces while preserving every column — and matches each masked line against
`DECLARATION_PATTERNS`, six rows covering `function`, class-like keywords, `type`/`interface`/`enum`,
`const`/`let`/`var`/`val`, `fun`/`def`/`fn`/`func`, and a catch-all "method" row. Python gets an indentation
stack so nested defs get a `container` and become `method`. The result is four parallel structures: raw
`files`, masked `codeLines`, a `definitions` map from name to records, and a flat `symbols` list. Three small
helpers ship with it: `safeRelativePath`, `identifierAt`, `documentPath`.

`src/viewer/15-semantic-navigation.js` is the renderer half. `wordAtCursor` and `symbolAtDiffCaret` pick the
identifier under the caret — the diff one maps a diff row back to a real file line via `diffLineNumber`, and
deliberately supports the base side too. `queryProjectAnalysis` posts `{kind, symbol, path, line, column}`
through `window.kakapoAnalysis.query` and discards answers `analysisGenerationIsCurrent` says are stale.
`goToDefOrUsages` (the Cmd+B path) asks for `definition`: more than one result opens the peek, one result
jumps, and if the single result is the line the caret is already on it re-asks for `references` instead.
`goToImplementation` asks for `implementation`. When there is no analyzer — the standalone HTML export — the
file falls back to an in-memory scan of embedded files (`findSymbolDefinition`, `definitionMatchers`,
`findUsages`, capped at 500 hits) and renders the `#usages` popup itself, now anchored under the live
`.code-cursor` with flip-above-if-cramped and a reset-before-measure helper.

The thing a merger should notice first: this diff is purely additive. Nothing in it imports
`analysis-index.ts`, nothing registers the viewer slice, and no key binding appears for
`goToSymbolUnderCursor`, `goToSymbolFromDiff`, `goToImplementation` or `handleUsagesKey`. The wiring is
either already there or missing, and this material cannot tell you which.

## 2. What might break

1. **`maskNonCode` in `src/analysis-index.ts` is wrong in both directions, and every consumer inherits it.**
   `blockComment` is per file but `quote` is re-initialised per line, and regex literals are not tracked. I
   transcribed the function and ran it: `const slashStar = /[/*]/;` opens a block comment that blanks the
   entire rest of the file, so `export function stillVisible()` two lines below produces no record at all; and
   the interior lines of a multi-line template literal are masked only on the backtick's own line, so a
   `function fake(a) {` sitting inside an HTML/SQL template becomes a real `definitions` entry. What you would
   see: Cmd+B on a symbol that is plainly declared in front of you reports "definition not found" for
   everything below one such regex, while the peek list for other names contains lines from inside string
   literals. The file's own comment claims this one policy is what stops definitions, references and
   workspace symbols from disagreeing, so all three are wrong together.

2. **`DECLARATION_PATTERNS` row 6 (`kind: "method"`) in `declarationFromLine` records calls as
   declarations.** The row is `NAME(args)` followed by `{` or `=>`, and the only guard is
   `/^(if|for|while|switch|catch)$/`. Run against sample lines it declares `describe`, `it`, `setTimeout` and
   `return` — `return (value) => {` is a declaration named `return`. What you would see: Cmd+B on a common
   name opens a peek listing hundreds of call sites as definitions; and because `goToDefOrUsages` compares
   `def.lineIndex` to the caret line, standing on one of those call lines makes Cmd+B silently switch to
   "find references" instead of jumping. `definitionMatchers` in the viewer spells the same table a second
   time with seven rows instead of six and no masking at all, so the two engines answer the same question
   differently.

3. **`goToDefOrUsages`, `src/viewer/15-semantic-navigation.js:55 — the fallback is not reserved for the mode
   its comment names.** The comment says the in-memory scan is for standalone HTML only, but control reaches
   it whenever `response` is falsy *or* `response.ok` is false *or* `defs` is empty *or* `defs[0]` exists but
   is not on the caret line and `openSourceAt` was not reached. `queryProjectAnalysis` also returns `null` for
   a stale generation and `.catch(function () { return null; })` swallows every error. What you would see: the
   analyzer correctly answers "no definition" (or times out, or its answer is stale after an index rebuild)
   and Cmd+B jumps you to a regex guess on an unrelated line, with nothing on screen saying the real engine
   was overruled.

4. **Neither file is wired in by this change, and the viewer slice declares plain top-level functions.**
   `findUsages`, `openUsages`, `showUsages`, `closeUsages`, `renderUsages`, `handleUsagesKey`,
   `findSymbolDefinition` and `escapeRegExp` are `function` declarations; if another slice in the same global
   scope already defines any of those names, the later one wins silently and which one that is depends on
   load order. What you would see: either Cmd+B does nothing at all (the slice was never added to whatever
   list orders these files), or it works and a fix made in the other copy changes nothing.

5. **`goToImplementation` builds one request out of two different carets.** `var name = symbol ?
   symbol.name : wordAtDiffCaret()` but `var loc = symbol || caretSourceLoc()`. When the source viewer is
   visible and `wordAtCursor()` returns null — caret on whitespace, or `file.embedded` false — the name comes
   from the diff caret while the position comes from the source caret. What you would see: Cmd+Alt+B pressed
   on a blank line in the source view opens an implementations list for whatever token the diff pane's caret
   last sat on. The same `!file.embedded` guard means `goToSymbolUnderCursor` reports "no symbol" without ever
   asking the analyzer, in exactly the mode where an analyzer exists.

## 3. What I could not determine

- Who imports `analysis-index.ts`, who answers `window.kakapoAnalysis.query`, and whether any list orders the
  viewer slices and now names `15-semantic-navigation.js`. No find-usages, and the change contains no caller.
- Whether any of the viewer slice's function names already exist elsewhere — i.e. whether this is new code or
  a second copy of code that is still running. That decides risk 4 completely and I had no way in.
- Whether `usageItems` and `usageActive` are declared elsewhere, and with `var` or `let`. `openUsages`
  assigns both; if they are undeclared this either creates globals or throws, and `renderUsages` reads
  `usageItems.length` unguarded.
- Why seven optional helpers are `typeof`-guarded (`openSemanticPeek`, `closeSemanticPeek`,
  `analysisGenerationIsCurrent`, `semanticNavigationLocations`, `semanticDocumentPath`,
  `semanticCommentOnlyLine`, `semanticTestPath`) and `openAnalysisUsagesFallback` at line 135 is not. If the
  guards exist because some build ships without those slices, that one call throws in that build.
- Whether `file.embedded` is ever true in the app (as opposed to the standalone export). Everything in the
  source-view path is gated on it.
- Whether `monaco.noSymbol`, `monaco.definitionNotFound`, `monaco.referencesNotFound` and
  `monaco.implementationNotFound` exist in every locale, and whether those strings contain `{symbol}` — the
  `.replace('{symbol}', ...)` is unconditional, so a string without the token loses the name silently.
- What `escapeHtml` escapes. `renderUsages` puts a file path inside a `title="..."` attribute with it.
- Whether `buildProjectIndex` is ever called more than once, cached, or invalidated, and whether anything
  bounds its total size. The only limits I can see are 30,000 files and 1 MB each, and `files`, `fileMap` and
  `codeLines` all retain content at once, so peak memory is roughly twice the project's source bytes.
- Who calls `safeRelativePath`, and whether absolute paths ever arrive there — it returns `undefined` for
  every absolute path, and its `rel.startsWith("../")` check does not reject the exact string `".."`.
- What `AnalysisLocation` from `./lsp.js` requires. `SymbolRecord` supplies `path`, `lineIndex`, `column` and
  `text`, and I could not see whether consumers read `text` or `declaration`, which hold the same value here.
- Whether `findRipgrepBinary()` is available in the process that builds the index. If it returns nothing the
  index is silently empty, and that is indistinguishable from "symbol not found".
- No diagnostics, no tests, no run: I could not tell whether a consumer downstream already filters the junk
  records from risks 1 and 2, nor whether `symbols` and `codeLines` are used by anyone at all.
