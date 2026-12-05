# pr156-budget — reader B

## 1. What this change does

This adds a hand-rolled, regex-based symbol index so that code navigation can answer questions without a
language server, and the renderer half that asks those questions.

`src/analysis-index.ts` is a new main-process module (every line in it is an addition, starting at line 1).
It declares the data shapes first: `SymbolRecord` is an `AnalysisLocation` from `./lsp.js` widened with
`name`, `symbolKind`, `declaration` and an optional `container`; `RegexIndex` holds four maps/arrays over a
project — raw file text (`files`), the masked code lines per file (`codeLines`), declarations grouped by
name (`definitions`), and a flat `symbols` list. Three machines sit under that:

- `maskNonCode(content, path)` blanks comments and string literals to spaces while keeping every column
  where it was, so a column measured on the masked text is still valid against the real line. It handles
  `//`, `/* */`, `#` for `.py/.rb/.yaml/.yml/.toml`, `--` for `.sql`, Python triple quotes, and single,
  double and backtick quotes with backslash escaping. The comment above it states the intent of the whole
  module: definitions, references and workspace symbols are all meant to share this one lexical policy so
  they cannot disagree about what is code.
- `DECLARATION_PATTERNS` is a six-row table — function, class/interface/object/enum/trait/struct,
  type/interface/enum, const/let/var/val, `fun|def|fn|func`, and a catch-all "method" row — covering
  roughly a dozen languages in one pass. `declarationFromLine` runs the rows in order, takes the first hit,
  picks the name out of group 2 for the keyword-carrying rows and group 1 otherwise, drops five control
  keywords (`if|for|while|switch|catch`), and records the column as `indexOf(name)`.
- `buildRegexSymbolIndex(files)` normalises path separators, skips whatever `documentPath()` rejects, masks
  each file once, then walks its lines collecting records, with a `pythonClasses` indent stack on the side
  so Python methods can be attributed to their enclosing class.

The imports and the unused constants say what the rest of the file (about 82 lines I did not reach) does:
`spawn` plus `findRipgrepBinary` from `./search.js` means it shells out to ripgrep — most plausibly to
enumerate the files to index and/or to find references — bounded by `CODE_EXTENSIONS` (33 extensions),
`MAX_INDEX_FILES = 30_000` and `MAX_INDEX_FILE_BYTES = 1_000_000`, none of which the code I was shown
actually consults.

The other half, `src/viewer/15-semantic-navigation.js`, is +296 lines I was not shown at all. The window's
reading order names `wordAtCursor` in it and says both of its callers changed with it, so it is the
renderer-side slice that turns a caret position into a name to look up and routes the answer somewhere.

For whoever merges it: 232 + 296 = 528, which is the whole change, and all of it is additions. No existing
file was touched, nothing was deleted, and no call site was migrated. So this lands the engine and its
renderer entry point, and does not, in this diff, move any existing consumer onto it.

## 2. What might break

1. **The `method` row of `DECLARATION_PATTERNS` (`src/analysis-index.ts` line 37) cannot tell a declaration
   from a call.** `^\s*(modifiers)*(name)\s*\([^)]*\)\s*(?::…)?\s*(?:\{|=>)` matches any line that opens a
   brace or an arrow after a parenthesised list, and the only guard is a five-word denylist in
   `declarationFromLine` (`if|for|while|switch|catch`). `it("x", () => {`, `describe(…) => {`,
   `foreach (var x in y) {`, `lock (x) {`, `using (x) {` all become `symbolKind: "method"` records. In a
   repository with tests, the commonest names in `definitions` will be `it`, `describe` and `test`, one
   record per call. What you would see: go-to-declaration on an ordinary name jumps to a random call site
   or offers a popup of hundreds of identical-looking candidates, and the workspace-symbol list is mostly
   junk. The same row fails in the other direction for Go — `func (r *T) Method() {` matches neither the
   `func` row (no name directly after `func`) nor the method row (the receiver list sits before the name),
   so every Go method with a receiver is simply absent and navigation to it silently does nothing.

2. **`maskNonCode` (`src/analysis-index.ts` lines 50-55) keeps block-comment state across lines but not
   string state.** `blockComment` and `tripleQuote` are declared outside the `.map()` and survive; `quote`
   and `escaped` are declared inside it and reset on every line. So a multi-line string that is not a
   Python triple quote is masked only on its first line: a JS/TS template literal, a Go raw string, a Ruby
   heredoc. Two visible consequences. The body of a multi-line template literal is indexed as code, so HTML
   or SQL held in backticks produces declarations for text that is not code; and the line carrying the
   *closing* backtick opens a fresh quote there, which blanks the rest of that line, so a real declaration
   sharing that line disappears. What you would see: go-to-declaration landing inside a string literal, and
   symbols that exist in the file not being found at all. Because the comment above this function makes it
   the single lexical policy for definitions, references and workspace symbols, whatever it gets wrong is
   wrong identically in all three, which is exactly the failure that is hardest to spot.

3. **Nothing in this change consumes the module, so the promise in its own comment is not kept by it.** The
   change is 528 lines, all added, across two new files, with no deletions and no modified consumer; the
   window also told me `SymbolRecord` has no callers anywhere in the project. Either of two things is true
   and I cannot tell which. If the index is not wired up, the change is inert: a reviewer presses the
   navigation keys, sees exactly the old behaviour, and concludes the feature works when nothing new ran.
   If instead an older heuristic still exists elsewhere (likely — something answered these questions
   before, and the viewer slice is numbered 15 in an existing load order), then the sentence "every
   heuristic consumer shares this one lexical policy" now describes an intention rather than the tree, and
   the two copies will disagree on exactly the cases in risks 1 and 2 — one key goes to the right place,
   the next goes somewhere else, on the same symbol. This risk gates the first two: it decides whether they
   are reachable.

4. **Cost is unbounded in the code I was shown.** `buildRegexSymbolIndex` applies none of
   `CODE_EXTENSIONS`, `MAX_INDEX_FILES` or `MAX_INDEX_FILE_BYTES`; its only filter is `documentPath`. The
   masker is per-character and allocates two strings for every character (`line.slice(index, index+2)` and
   `line.slice(index, index+3)`) on top of `line.split("")` and `out.join("")`, and each record stores the
   source line twice (`declaration` and `text`). One minified bundle is one line of a million characters.
   What you would see: opening a large repository, or one containing a `.min.js` or a generated `.json`,
   freezes the app while the index builds, with memory climbing; if those caps are applied only on the
   ripgrep enumeration path below my cutoff, any other caller of this exported function bypasses them.

5. **`wordAtCursor` in the unread `src/viewer/15-semantic-navigation.js` has to agree with the identifier
   class used here.** Every pattern in `DECLARATION_PATTERNS` captures `[A-Za-z_$][A-Za-z0-9_$]*`, and
   `definitions` is keyed on exactly that string. If the renderer's word-under-caret includes `-`, `.`,
   `:`, `#` or `?`, or stops at `$`, or hands over text taken from a line the renderer tokenised
   differently, the lookup key never matches a key in the map. What you would see: the navigation key does
   nothing at all on perfectly ordinary symbols, with no error and no popup — and it would fail per
   language, which looks like a server problem rather than a string-slicing one.

## 3. What I could not determine

- **The whole renderer half.** 296 of the 528 lines, `src/viewer/15-semantic-navigation.js`, were not shown.
  I do not know what `wordAtCursor` treats as a word, which two callers changed with it, how the renderer
  reaches the main process, what it does with a record, or what happens when there are many candidates.
  Risk 5 is deduced from the shape of the key on this side only.
- **The last ~82 lines of `src/analysis-index.ts`**: where `CODE_EXTENSIONS`, `MAX_INDEX_FILES` and
  `MAX_INDEX_FILE_BYTES` are enforced, what `spawn` and `findRipgrepBinary` are actually used for (file
  enumeration, reference search, or both), whether `definitions` and `symbols` are deduplicated or capped,
  and the push side of the `pythonClasses` stack that is popped at line 147 — I saw the pop, never the push,
  so I cannot say whether `container` is right.
- **`documentPath`**, called at line 135, is neither imported in lines 1-5 nor defined in anything I saw. I
  cannot say what it excludes, which matters because it is the only filter in the indexing loop.
- **Whether anything calls this.** No consumer is in the diff. I wanted find-usages on
  `buildRegexSymbolIndex`, `maskNonCode` and `RegexIndex`, and the window only offers a caller count for
  the symbol its reading order chose — which said `SymbolRecord` has none. Without that I cannot separate
  "new engine, not yet wired" from "second engine, now competing".
- **Whether an older copy of this heuristic exists**, which the comment at lines 43-44 implicitly claims it
  replaces. That claim is about files the change does not touch, and I was shown none of them.
- **`AnalysisLocation` in `./lsp.js`.** `SymbolRecord` is built with `path`, `lineIndex`, `column` and
  `text`, and `text` is never declared in `SymbolRecord`, so I inferred those four come from the base type.
  I never saw it, so I cannot confirm field names, whether `lineIndex` is 0-based everywhere it is consumed,
  or whether `column` is expected in characters or in UTF-16 units.
- **Whether `column: Math.max(0, line.indexOf(name))` is right.** `indexOf` returns the first occurrence of
  the name as a substring of the masked line, not the position the regex matched it at. I could not
  construct a declaration where that differs with confidence, and I could not test it.
- **Test coverage: apparently none.** Both reading-order rows end with "no changed test names this file",
  and no test file appears in the change. So I cannot tell whether the masker or the six-row pattern table
  is pinned by anything, or whether the patterns were derived from real files or written from memory.
- **No run of anything**: no compiler or language-server diagnostics, no test result, no measurement behind
  risk 4, which is an argument from the shape of the code rather than a number.
- **No commit message, PR text, branch, author or history**, so I could not tell whether `.json`, `.yaml`,
  `.toml` and `.sql` are in `CODE_EXTENSIONS` deliberately (declaration patterns will mostly miss in them)
  or by copying a list from elsewhere.
