# Reader A — pr156-budget

## 1. What this change does

This adds a hand-rolled, language-server-free symbol index: a module (`src/analysis-index.ts`, +232, which
reads as an entirely new file — the hunk starts at new-file line 1 and every line in front of me is an
addition) plus a matching renderer half (`src/viewer/15-semantic-navigation.js`, +296) that I never got to.

The machinery in the part I can see is three pieces:

- **A shared lexer.** `maskNonCode(content, path)` walks each line character by character and overwrites
  comments and string bodies with spaces, keeping every other character at its original column. It carries
  block-comment and Python triple-quote state across lines, resets quote state per line, and picks its
  comment syntax from two extension sets (`HASH_COMMENT_EXTENSIONS` for `.py/.rb/.yaml/.yml/.toml`,
  `DOUBLE_DASH_COMMENT_EXTENSIONS` for `.sql`). The offset-preserving part is load-bearing and the comment
  above it says why: every consumer downstream — definitions, references, workspace symbols — is supposed to
  share one answer to "what here is code", so a column measured on a masked line is still a real column in
  the source.
- **A declaration table.** `DECLARATION_PATTERNS` is six ordered `{kind, re}` rows (function, class/
  interface/object/enum/trait/struct, type, variable, `fun|def|fn|func`, and a trailing "method" row for
  `name(args) {`). `declarationFromLine` runs them in order, takes the first hit, picks the name out of
  group 2 or group 1 depending on which keyword matched, rejects five control-flow keywords, and returns a
  `SymbolRecord` = `AnalysisLocation` + `{name, symbolKind, declaration, container?}`, with `column` found by
  `line.indexOf(name)` on the *masked* line and both `declaration` and `text` set from the raw line.
- **A whole-corpus build.** `buildRegexSymbolIndex(files)` produces a `RegexIndex` holding four things: the
  file text by path, the masked lines by path, a `definitions` map, and a flat `symbols` array. It skips
  anything `documentPath()` says is a document, splits raw and masked in parallel, and tracks Python class
  nesting by masked indentation so methods can get a `container`.

`CODE_EXTENSIONS` claims about 30 extensions. `MAX_INDEX_FILES = 30_000` and
`MAX_INDEX_FILE_BYTES = 1_000_000` are declared. `spawn` and `findRipgrepBinary` are imported and unused in
everything I was shown, so there is a ripgrep subprocess further down the file that I did not reach.

For the person merging it: this is a fallback-navigation engine, and its quality is entirely the quality of
six regexes and one hand-written lexer over 30 languages. Nothing in the material says it is wired to
anything — the window's own reading order leads with "SymbolRecord: nothing in this project calls it" — and
no test name changed in either file.

## 2. What might break

1. **The "method" row of `DECLARATION_PATTERNS` matches ordinary calls, not just declarations**
   (`src/analysis-index.ts`, table row 6:
   `([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*(?::\s*[^=]+)?\s*(?:\{|=>)`, with the only guard being
   `/^(if|for|while|switch|catch)$/` in `declarationFromLine`). `it("x", () => {`, `describe(...)`,
   `test(...)`, `useEffect(() => {` and `return (a) => {` all satisfy it: `[^)]*` stops at the `)` of the
   inner `()` and the alternation accepts the following `=>`. Masking the string literal does not help,
   because the name is outside it. **What you would see:** go-to-declaration on a common identifier jumping
   into the middle of a test file or a React hook call; a definitions entry for `it`, `test`, `describe` or
   `return` with one record per call site in the repository; a usages/declaration list hundreds of rows long
   for a name nothing declares. This is the bug that is loudest to a user because it fires on every
   JavaScript/TypeScript test file.

2. **The index build is unbounded and allocation-heavy in the loop as shown**
   (`buildRegexSymbolIndex`, the `for (const file of files)` body, and `maskNonCode`'s
   `const out = line.split("")`). Nothing in the visible code reads `MAX_INDEX_FILES` or
   `MAX_INDEX_FILE_BYTES`; the loop walks every file it is handed. The mask allocates one array of
   single-character strings per line and joins a fresh string per line, and `codeLines` keeps that masked
   copy of the whole corpus resident alongside the originals. Inferred, not measured — I could not run
   anything. **What you would see:** opening a large repository stalls on indexing, the window's memory
   climbs by roughly the size of the corpus again, and the first navigation after opening is slow or the
   window is unresponsive. If the two caps really are enforced only in the caller, a caller that forgets them
   has no second line of defence.

3. **The lexer mis-lexes several of the languages `CODE_EXTENSIONS` admits**, and each failure invents or
   destroys declarations (`maskNonCode`, the comment/quote dispatch at the `nextTwo === "//"` and
   `line[index] === "'"` branches, plus the two extension sets). Concretely: there is no regex-literal rule,
   so `/\//` or any JS regex containing `//` is read as a line comment and the rest of that line is blanked;
   `'` is a string opener for every extension, so a Rust lifetime (`<'a>`, `&'a str`) or a C char literal
   opens a phantom string that swallows the rest of the line; `.graphql`/`.gql` are indexed but not in
   `HASH_COMMENT_EXTENSIONS`, so every `#` comment in a schema is treated as live code; `.vue`/`.svelte` are
   indexed with no `<!-- -->` rule at all, so commented-out markup and script are indexed as real
   declarations. **What you would see:** go-to-declaration landing inside a comment or on a commented-out
   line; a symbol that plainly exists not being found, specifically on lines that contain a regex; and the
   bogus definitions concentrated in whichever of these languages the repository actually uses.

4. **`documentPath(path)` is called in `buildRegexSymbolIndex` and is neither imported nor defined in
   anything I was shown** (`src/analysis-index.ts`, the `if (documentPath(path)) continue;` guard, against
   the five visible imports). If it is a hoisted `function` further down the file this is fine; if it is a
   `const`/arrow declared below, the first file indexed throws a `ReferenceError` in the temporal dead zone.
   Either way, an invisible predicate decides the entire corpus. **What you would see:** either the whole
   index-build path throwing on first use and navigation silently falling back, or a class of files
   (whatever counts as a "document") having no symbols at all, with nothing on screen saying why.

5. **The two halves may not meet, and nothing proves they do.** The window's reading order says
   `SymbolRecord` has no caller in the project, while `wordAtCursor` in the unseen
   `src/viewer/15-semantic-navigation.js` has "all 2 callers changed with it". A main-process TypeScript
   index and a renderer script cannot call each other directly, so there is an IPC or preload contract in the
   +296 lines I never saw, and 528 new lines changed no test name. **What you would see:** the feature
   quietly never engaging — navigation behaves exactly as before and the index is dead weight — or the
   renderer passing a caret position in different units than `lineIndex`/`column`, so every jump lands one
   token or one line off.

## 3. What I could not determine

- **The entire second file.** `src/viewer/15-semantic-navigation.js` (+296, more than half the change) was
  not shown. I do not know what `wordAtCursor` returns, what its two changed callers do with it, which
  keystrokes are now routed through this index, or whether the renderer and the index agree on line/column
  units. Risk 5 is unresolvable from the material.
- **The remaining ~83 changed lines of `analysis-index.ts`.** My budget stopped inside the main loop at
  `if (!record) continue;`. I never saw how `definitions` is keyed (bare name? collisions? a cap?), whether
  `symbols` is bounded, where `pythonClasses` is pushed, how `container` is assigned, what `documentPath`
  is, or what `spawn` and `findRipgrepBinary` are for — presumably a ripgrep-backed reference search, whose
  argument handling and process lifetime I cannot review at all.
- **Whether the caps are enforced anywhere.** `MAX_INDEX_FILES` and `MAX_INDEX_FILE_BYTES` are declared and
  unread in what I saw. I wanted the caller of `buildRegexSymbolIndex`, and there is no caller to look at.
- **Whether this is new code or a replacement.** Everything reads as added, but I have no commit message,
  no branch, no pull-request text and no deletions, so I cannot tell whether an older index was removed in
  the unshown file (which would turn "nothing calls `SymbolRecord`" into "the callers are elsewhere and
  unchanged", a very different review).
- **Whether it compiles.** No diagnostics, no language server, no build, no test run. `SymbolRecord` sets
  `text:` on its return value, which implies `AnalysisLocation` in `./lsp.js` declares `text`, but
  `./lsp.js` is not in the change and I could not open it. Same for `findRipgrepBinary`'s signature.
- **Whether this engine is the primary answer or a fallback.** This decides the blast radius of every risk
  above. If a real language server answers first and this only fills gaps, risks 1 and 3 are annoyances; if
  it answers first, they are wrong jumps on common code.
- **The language mix of the repositories users actually open.** Risk 3 is a set of named, specific lexer
  holes, but which of them a user ever meets depends on that mix, and I had no way to weigh them.
- **Cost, measured.** I could not run the mask over a real corpus, so risk 2 is reasoning about the code's
  allocation shape, not a number.
