# Kakapo

**A desktop diff reader for what the AI actually changed. Run it from your terminal, in the repository you are working in.**

*[한국어 README](README_KR.md)*

Coding agents are fast. Reading their output is not. Kakapo is built for that half of the loop: a real diff, real language-server navigation, and review comments that live beside the code.

## Why Kakapo

**The diff is the source of truth, not the chat log.** An agent's "done ✅" is a claim. Kakapo opens the actual Git diff in an IntelliJ-style side-by-side view, with folded context you can expand, hunk navigation (`F7`), and per-file *Viewed* state — so you review what landed, not what was reported.

**Comment on a line; the thread stays with the code.** Press `?` on any line to ask a question or request a change — one comment per line, so asking again on a line you have already commented on reopens that comment instead of stacking a second beside it. `F8` walks every thread until nothing is left open. `⌘⇧/` assembles every open comment into one document to copy — just your comments, nothing prepended — to paste wherever the agent is. The thread itself is a plain file, so an agent told its path can append answers back onto the cards that asked.

**IDE-grade reading with zero setup.** Go to definition, references, implementations and workspace symbols work across the diff via real language servers, and Semantic Peek answers them inline instead of taking you out of the review. Project search runs on bundled ripgrep. Nine language toolchains ship inside the app — no `PATH` lookup, no installs, no editor plugins.

**It never writes into tracked project files.** Review threads live under `.git/` (Git never tracks its own directory, so `git status` stays clean, and a cwd-sandboxed agent can still reach them). Everything else lives in the OS application-data directory, keyed by absolute workspace path. Plain JSONL, Markdown and JSON — fully local, no account, no telemetry, MIT.

## The loop

1. The agent works in your own terminal.
2. `kakapo` in that repository opens its diff — `F7` between hunks, `Space` to mark a file reviewed.
3. `?` on a line to ask a question or request a change.
4. `⌘⇧/` gathers every open comment into one document; copy it and paste it wherever the agent is.
5. The agent appends its answers to the same file. Each one is drawn under the comment it answers, and a **Why** note it leaves stands on the line it explains.

## Install

### macOS (Apple Silicon)

```bash
brew install --cask happy-nut/tap/kakapo
```

That installs the app *and* the `kakapo` command, so `kakapo .` in a repository works straight away. The
build is unsigned — the cask clears the quarantine flag for you, which a manual download does not, so a
`.dmg` taken from [Releases](https://github.com/happy-nut/kakapo/releases) still needs right-click →
**Open** on first launch.

`brew upgrade --cask kakapo` follows every release.

### From source

Requires Node.js 22.14+.

```bash
git clone https://github.com/happy-nut/kakapo.git
cd kakapo
npm install
npm run lsp:install
npm link
kakapo install-app   # optional: adds a Kakapo icon to Applications
```

`npm` installs a command, not an application, so kakapo lives in your terminal and nowhere else. `kakapo
install-app` adds an icon to Applications for Spotlight, Launchpad and the Dock; it launches the very CLI you
installed, so there is no second copy to go stale, and `kakapo uninstall-app` takes it away again.

## Running it

Run `kakapo` inside any Git repository or a package folder inside a monorepo — or any folder at all,
whose review is its source tree with an empty diff, indexed and navigable like any other. File > Open
Folder takes the same folders the command does. The welcome screen's recent list takes all of them but
a linked worktree, whose name and path say nothing about what it was cut for:

```bash
kakapo
kakapo /path/to/repository/package     # or any folder
kakapo path/to/file.ts                 # open the folder around it, landing on the file
```

Git is optional. A folder with no repository in it opens as its source tree with an empty diff, which is how
you read a file that was never going to be committed — a design note under `~/.claude`, a scratch directory,
an unpacked tarball.

Kakapo runs as a single instance. Running `kakapo` again from the same repository or worktree focuses the window already reviewing it; another repository opens its own window. Subfolders are normalised to the Git top level, so the same checkout never opens twice, while separate worktrees stay separate windows.

### Choosing what to compare

The toolbar pill says what the diff is comparing, and opens the two states you switch between all day:

| Key | |
| --- | --- |
| `⌥A` | Everything on this branch, measured against its merge-base with the branch you pick |
| `⌥U` | Only what is not committed yet |
| `⌥T` | How this working tree differs from that branch's tip |
| `⌥N` | What arrived since you last handed the review over |
| `⌥C` | Pick that branch — local branches and each remote's, asked a side at a time |
| `⌥L` | Open a pull request from its link |
| `⌥]` / `⌥[` | Next / previous patch set |

The bar's own name — **Patch sets** — opens the list those numbers are a summary of: one row per commit on the branch, with its subject, how many files it touched, how many lines each way, and when. A number on a button cannot say any of that, and "which one is 3?" is the question you come back to a worktree with. Pick a row and it becomes the base, exactly as clicking its number does. Once you have handed a review over, the rows up to that point are marked read and anything that arrived since is marked unread — the list form of what `⌥N` opens in one key.

"All changes" uses the **merge-base**, not the branch tip: `git diff main` against a `main` that has moved on shows other people's commits as your deletions.

`⌥N` is the one that needs no branch at all. Handing a review to an agent — the merged panel's copy — records HEAD as where you stopped reading, and `⌥N` then diffs that commit against the branch as it stands now: *what did it do while I was away*. The row names how many commits arrived and shows itself only once there is a mark to go to, so a repository you have never handed off from sees the menu it always had. An agent that rebased the commit you stopped at off the branch leaves a mark that is no longer an ancestor of HEAD; comparing against one of those would read as your own deletions, so the row disappears instead and `⌥N` says why.

`⌥T` is the question that needs the tip: *how does my tree differ from `origin/main`*, including the commits on it that I have not pulled. Reduced to a merge-base that diff comes back empty — their commits vanish into the shared ancestor — so the two modes are not the same question with a setting between them. `⌥A` for what this branch has done, `⌥T` for how it stands against another.

Opened with no flags, kakapo picks for you: the upstream merge-base when the branch has unpushed commits, otherwise `HEAD`. You can also say it up front:

```bash
kakapo --base main          # working tree vs main (review a whole AI feature branch)
kakapo --base v0.2.0        # vs a tag
kakapo --base 9f3c1a2       # vs a commit
kakapo --staged             # index vs HEAD
```

`kakapo --help` lists every flag; `--base` takes any revision and is validated before anything is launched — a typo is an error in the terminal you typed it in, not a window that never appears — and `--staged` and `--base` are mutually exclusive. For a narrower slice than the dropdown offers, the patch-set bar under the toolbar diffs any single commit on the branch against any other, and `⌘9` opens the commit graph — Enter on a commit opens it in the main review.

### When the base has moved under you

If the base has landed commits since your branch left it, the Changes tree says so on the rows affected:

| Badge | |
| --- | --- |
| **conflict** | The base changed these same lines. This will not merge cleanly. |
| **diverged** | The base changed this file somewhere else. It still merges, but you are not reading the whole story. |

Both sides are compared at the commit where they parted company, so the lines line up. It reads the local
object database only — no fetch, and nothing is written: not the working tree, not the index, not a ref. It
also works on changes that are not committed yet, which is the usual case for work an agent just wrote, and
a base that has not moved costs a single `git merge-base` call.

### Opening a pull request (`⌥L`, or as an argument)

Paste the link — or `owner/repo#12`, or just `12` for this repository — and the review becomes that pull
request: its merge base on the left, its head on the right, which is the diff GitHub's own Files changed
tab shows. The same link works from the terminal:

```bash
kakapo https://github.com/owner/repo/pull/12
kakapo owner/repo#12
```

This is the one thing in kakapo that reaches a network or uses an account, and it is worth saying what it
does. A link carries a number, and a number is not a branch name anywhere on disk, so this asks the GitHub
CLI (`gh pr view`) for the two branch names. Without `gh` installed it says so and changes nothing.

Then it fetches, because a pull request from a fork has no branch in your checkout at all and `refs/pull/*`
is not fetched by default — the case where there is nothing to resolve by hand. The two sides land under
`refs/kakapo/pull/<owner>/<repo>/<n>/`, so the commits survive a rebuild and a `git gc` while showing up in
no branch list, and re-opening the same pull request picks up whatever was pushed since. Nothing else in
the repository is touched: no branch is created, nothing is checked out, your working tree is left alone.
If the fetch fails — offline, or a private repository your credentials do not reach — it falls back to the
branches you already have and names what is missing.

## Shortcuts

| Key | Action |
| --- | --- |
| `⌘1` / `⌘2` | Files / Changes panel |
| `F7` / `⇧F7` | Next / previous change — each edit, including deleted lines, not each `@@` |
| `Space` | Toggle *Viewed* on the selected changed file |
| `?` | Comment on the current line |
| `F8` / `⇧F8` | Next / previous comment |
| `⌘⇧/` | All review comments (one hand-off document); press it again to put the panel away. Copying hands it over and archives it — the sidebar puts it back, `⌘Z` undoes |
| `⌘C` | In that document: hand over the selected comment — copying IS the hand-off, so what you copy is archived (`⌘A` first for all of it) |
| `⌥Enter` | In that document: hand the whole review over — the same copy-and-archive the button does |
| `⌘9` | Git history — commits, reflog, stashes |
| `⌘C` | In history: copy the selected commit's hash |
| `⌘F` / `⌘⇧F` | Find in file / in project (the ⌘⇧F rail also holds file search & recent files) |
| `⌥M` / `⌥W` / `⌥X` | In either search: match case / whole words / regular expression |
| `⌘⌥E` | In the find bar: search the selected lines only |
| `⌥↓` / `⌥↑` | In the find bar: walk back and forward through recent searches |
| `⌥S` | In Find in Files: the scope — the project, production files, test files, this module, changed files |
| `⌘E` | Recent files — the list on its own, press again to close. Type to filter (Korean typing is read as the QWERTY keys that made it) |
| `⌥A` / `⌥U` | All changes on the branch / only what is not committed yet |
| `⌥N` | What arrived since you last handed the review over |
| `⌥C` | Choose the branch "all changes" is measured against |
| `⌘⌥F7` | Who uses this — the flat list at the caret (IntelliJ's Show Usages) |
| `⌥F7` | Find usages — the same answer, grouped by what each usage *is* |
| `⌘F7` / `⌘⇧F7` | Highlight this symbol everywhere in the open file, writes apart from reads |
| `⌘⌥↓` / `⌘⌥↑` | Next / previous occurrence of the symbol under the caret |
| `⌘⌥T` / `⌘⌥M` / `⌘⌥S` | In the usage view: group by usage type / by module / by production-test |
| `⌘⌥D` / `⌘⌥F` / `⌘⇧⌥M` | In the usage view: group by directory / by file, and flatten the modules |
| `⌘⌥R` / `⌘⌥W` / `⌘⌥I` | In the usage view: show read access / write access / import statements |
| `⌘⌥B` / `⌘⌥O` | Go to implementation / workspace symbol |
| `⌥O` | Go to a class by name (types only) |
| `⌥G` | Files related to this one — its test, and its same-name siblings |
| `⌘⌥.` | Go to a `region` in this file |
| `⌘.` | Fold / unfold — the code block the caret is in, or the whole file in the diff |
| `⌘⇧-` / `⌘⌥=` / `⌘⌥-` | Collapse all / expand all / collapse recursively |
| `⌘⇧[` / `⌘⇧]` | Previous / next open file tab |
| `⌥R` | Rendered / raw — Markdown and CSV |
| `⌘⇧'` | Maximize the comments panel |
| `⇧⌥W` / `⇧⌥I` | Show whitespaces / show indent guides |
| `⇧⌥S` / `⇧⌥F` | Show sticky lines / highlight only the current declaration |
| `⇧⌥E` / `⇧⌥A` | Essential highlighting (errors only) / align changes in the side-by-side diff |
| `⇧⌥V` / `⇧⌥H` | Code Vision / inlay hints — what the language server would have written |
| `⌘⌥→` / `⌘⌥←` | Next / previous file in the diff |
| `⇧←↑↓→` | Extend the selection — `⇧⌥←→` by word, `⌘⇧←→` to the start / end of the line |
| `⌥D` | In the find bar: search only the lines this review changed |
| `⇧⌥P` / `⇧⌥C` | Copy this file as a patch / compare it with the clipboard |
| `⌘⇧Backspace` | Jump to this file's last change |
| `F1` | Quick documentation for the symbol under the caret |
| `⌘⇧P` | The type of the expression under the caret |
| `⌘F1` | The full message of the problem on this line |
| `⌘5` | Reading order — the changed files ranked by how far this change reaches out of itself |
| `⌘7` | Endpoints — every HTTP route this project declares |
| `⌘⇧S` | Analyze Stack Trace — paste one, and every frame in this project becomes a link |
| `⌘6` | Problems — everything the language servers found in this project, the review's own files first |
| `⌘⇧B` | Go to the declaration of this thing's **type** |
| `⌘F12` | This file's structure — filter, then jump |
| `⌘⌥]` / `⌘⌥[` | Next / previous declaration in this file |
| `⌥↑` / `⌥↓` | Extend / shrink the selection to the construct around the caret |
| `⌘P` | Search files by name (`store.ts:42` lands on the line) |
| `⌘⇧E` | Recent locations — where the caret has been |
| `⇧⇧` | Search Everywhere — recent files, files, symbols and actions in one list; again to widen the scope |
| `Tab` / `⇧Tab` | Step its tab strip: All, Classes, Files, Symbols, Actions, Text |
| `⌘⇧A` | Find an action by name — every command, with its chord |
| `⌥Space` / `⌘Y` | Quick definition — the code, without going there |
| `⌘⇧T` | This file's test, or back to what it tests |
| `⌘⇧Y` / `⌘⇧H` / `⌘⇧M` | Call / type / method hierarchy — press again for the other direction |
| `⌘U` | Go to the supertype — or, on a member, to the one it overrides |
| `F3` / `⌘F3` | Bookmark this line / show every bookmark |
| `⇧⌥1`…`⇧⌥9` / `⌥1`…`⌥9` | Number this line / go to that number |
| `⌘B` / `⌘`-click | Go to declaration, or its usages when the caret is already on it (IntelliJ's Go to Declaration is one key for both) — including into library code (a dependency, a stdlib module, a bundled type stub, an entry inside a `.phar`, a class a server can decompile for itself), which opens read-only. A definition the server publishes only on the web — Sorbet answers its stdlib with a github.com link — opens in your browser instead. A class in a JDK image reports where it is: reading one needs a decompiler kakapo does not ship, and only Java has a server that decompiles on its own |
| `⌥F1` | Reveal the open file in the sidebar |
| `⌘↓` / `F4` | Open the source of the row selected in the sidebar, or of the diff line at the caret. IntelliJ's Edit Source, which acts on a selected row and does nothing in the editor — the declaration is `⌘B` alone there, and used to be `⌘↓` here too |
| `F2` / `⇧F2` | Next / previous problem the language server found |
| `⌥Enter` | On a flagged line: draft the change request that asks an agent to fix it |
| `⌘Enter` | Run the `.http` request at the caret |
| `⌘⇧Enter` | Run every request in the `.http` file, in order |
| `⌘⇧C` | Copy the `.http` request at the caret as a `curl` command |
| `⌘K` | Copy the caret's `file:line` |
| `⌘+` / `⌘-` / `⌘0` | Zoom the interface in / out / back to actual size |
| `⌘,` | Settings |

Settings ▸ Shortcuts lists the rest.

## Getting around

Most of this is IntelliJ's keymap, because most of it was already: `⌘B` declaration or usages, `⌥F7` find usages,
`⌘⌥B` implementations, `⌘⌥O` workspace symbols, `⌘E` recent files, `⌘⇧F` find in path, `⌘L` go to line,
`⌥F1` reveal in the sidebar, `F2`/`⇧F2` next problem, `⌘[`/`⌘]` back and forward, `⌘↓`/`F4` open the
selected row's source.

What this adds:

**Find usages** (`⌥F7`) — the same answer `⌘⌥F7` gives, grouped by what each usage *is*: the
writes together, the `extends` clause, the `new`, the type parameters, the lines that only
mention the name in a comment or a string. An import is not one of them: naming a symbol in an
`import`, `use`, `require`, `#include` or `@import` line is how a file reaches it, not a place that does
anything with it, so the caret popup leaves them out entirely while the usage view keeps them under their own
heading and `⌘⌥I` takes them away. That split is IntelliJ's: Show Usages omits imports, Find Usages groups
them. Forty references to one symbol is a list you scroll; the same
forty under eight headings is a list you read, and "which of these forty write to it" is usually the
question you pressed the key for. The group names are IntelliJ's own — "Value write", "Usage in
extends/implements clause", "New instance creation" — taken from `UsageViewBundle.properties` in
intellij-community rather than invented here, so a reader who knows the IDE recognises them. A plain call
site has no usage type in IntelliJ either; it shows under *Unclassified*.

The comment and string hits are kept, under a *Non-code usages* divider, which is a change: the caret
popup drops them silently, and "no usages" when there are four mentions in comments is a wrong answer.
`⌥P` — the same chord and the same toggle Find in Files has — takes them and the test files out again.

**Pictures, video and sound** — a change to a `.png` is the two pictures side by side, the base revision's
and the working tree's, instead of `Binary files differ` and an empty pane; a side the file does not stand
on says so rather than leaving a hole. Everything Chromium decodes for itself is covered — png, apng,
jpeg, gif, webp, avif, bmp, ico; mp4, m4v, mov, webm, ogv; mp3, m4a, aac, wav, flac, opus; and pdf — and a
video or a sound file opens as a player with controls, in the diff and in the source view. The bytes travel
over the asset channel when the pane is reached, never inside the review itself, so a directory of screen
recordings costs nothing to scroll past.
What a line *cannot* say is whether a declaration is a field or a local, so those two IntelliJ types are
not in the table: a header that is right half the time is worse than no header.

**Highlight in this file** (`⌘F7` / `⌘⇧F7`) — every occurrence of the symbol under the caret in the open
file, writes in a second colour, `⌘⌥↓`/`⌘⌥↑` to walk them, `Esc` to put it away. IntelliJ's Find Usages in
File and Highlight Usages in File, which do the same thing from two chords. This one is name-based, not
semantic — two locals that share a name light up together, exactly as IntelliJ's own Find Word at Caret
does — and it asks no language server, so it answers while a cold one is still indexing. `⌥F7` is the
semantic answer when the difference matters. The chords were a second spelling of `F8`/`⇧F8`'s comment
stepping before this; a duplicate is not worth IntelliJ's two in-file usage keys. In the diff it reads
the rendered rows instead of the file, so it lights the symbol in *both* panes — the base version and
the working tree — and `⌘⌥↓`/`⌘⌥↑` walk the pane the caret is in.

**Modules, and which files are tests** — IntelliJ never shows a flat list. Every list it has is divided
by what the files *are*: which module they belong to, and whether they are production code, test code or
a library. kakapo now reads that division from the project itself — `.idea/modules.xml` and the
`.iml` files when the repository has been opened in IntelliJ (`isTestSource="true"` is where the IDE's own
answer lives), otherwise the build tool's workspace manifest: pnpm, npm workspaces, a Cargo workspace,
`go.work`, `settings.gradle`, a Maven aggregator pom. Only when none of those exist does it fall back to
guessing from path names.

What that buys, in the places a path is listed: both trees are grouped by module the way IntelliJ's
Project window is — the modules come out flat at the top under their own names (`@acme/ui`, not the
`packages/ui` it happens to live in), the folder they sit in stops being a row, and what is left of each
path hangs under its module. Folders in no module stay where they were, below. The trees also tint test
files and mark a test source root with IntelliJ's own folder icons; Go to File, Go to Symbol and the
Problems list carry the module on the right of every row, which is what the question "which `Button.ts`?"
actually turns on; and the usage view (`⌥F7`) gets IntelliJ's whole grouping stack rather than two levels
of it.

A repository with one module is not divided by this — a heading every row is under is furniture, not a
division — so a single-package repository looks exactly as it did.

**The usage view's two toolbars** — IntelliJ's usage view is a tree, and what it is a tree of is a stack
of grouping rules with ranks: non-code, then Production/Test, then usage type, then module, then
directory, then file (`UsageGroupingRulesDefaultRanks` in intellij-community — the ranks are why that
order is not a matter of taste). Each rank is a chip above the list, with IntelliJ's own default on or
off: usage type, module, directory and file on, modules flattened, Production/Test off until you ask
for it. IntelliJ has two directory ranks and ships them differently — `isGroupByPackage` is on and
`isGroupByDirectoryStructure` is off (read out of `UsageViewSettings`' own constructor; the six
booleans the no-argument constructor passes are placeholders behind a Kotlin default mask). The one
that is on is a node per path segment; the one that is off is a node for the whole path, which is what
this rank used to be. So it is the first now: `src`, then `viewer`, then the file. A segment that
branches nowhere is joined to the one below it, so `.claude/skills/verify-kakapo` is one node and not
three with a single child each — IntelliJ makes that a toggle (`isCompactMiddleDirectories`, off), and
kakapo does not, because a division that would divide nothing is not drawn here. The path is read from
the module's own root while the module rank is on, which is why `packages` is not repeated under every
module; `⌘⌥M` turns the modules off and the whole path comes back as depth. A result that reaches more
than ten files opens with those directory nodes folded, because a tree that is open to every leaf is
the flat list it replaced. Beside
them is its filtering toolbar — show read access, show write access, show import statements — and `⌥P`,
which was already here. The chords are IntelliJ's too, from `$default.xml`: `⌃⌥T`/`⌃⌥M`/`⌃⌥D`/`⌃⌥F`
arrive here as `⌘⌥T`/`⌘⌥M`/`⌘⌥D`/`⌘⌥F` (that file gives the module rule a
second chord, `⌃⌥P`, which is not the directory's). A division that would divide nothing is not drawn: a
single-module repository gets no module header, and a list that is nothing but call sites gets no heading
at all.

**What that looks like** — IntelliJ never says "test file" in words, and neither does this now. It tints
the row (its File Colors: green for tests, yellow for generated code — `FileColorManagerImpl`'s own
values) in both trees and on the editor tab, and it marks the folder itself with the green-and-orange
pair its `testSourceFolder` icon draws, the blue square its `Module` icon draws, and the bars its library
icon draws — the polygons and the hexes are IntelliJ's, on kakapo's own folder outline. The usage view is
a tree: every node folds, carries the icon for what it is, and says how much is under it ("3 usages");
the occurrence itself is bold inside the line it sits on; and Expand All / Collapse All are the two
buttons IntelliJ's own usage-view toolbar has. The file's NAME is left its own colour throughout — that
already means new, edited or staged here, and one more meaning on the same pixels is one too many.

**Find in Files' scope** (`⌥S`) — IntelliJ's scope dropdown, with the scopes that mean something in a
review: the whole project, production files, test files, this file's module, or only the files this change
touches. The scope goes *with* the query rather than being applied to its answer — ripgrep is asked for at
most 500 matches, and a scope applied afterwards would cut the wrong 500 first.

**The find bar's toggles** (`⌥M` match case, `⌥W` whole words, `⌥X` regular expression, `⌘⌥E` in
selection) — IntelliJ's editor find toolbar carries four toggles beside the match count, and `⌘F` now
carries the same four. The first three share their chord with Find in Files; their *state* does not, the
way IntelliJ keeps the editor search's case and word settings apart from the project search's — "is this
word in this file" and "is this string in the project" are not asked with the same precision. A pattern
that will not compile is named as a bad pattern rather than searched for. `⌥↓` and `⌥↑` walk through recent searches, which is IntelliJ's Search History dropdown stepped
through in place because the bar is one line wide; they answer only while the field itself has the
keyboard, so the code surface keeps its own `⌥↓`. `⌘⌥E` narrows the search to the
lines that were selected when `⌘F` opened, and a selection spanning more than one line turns it on by
itself: a reviewer who selected a block and reached for find meant that block. Line granularity, where
IntelliJ restricts to the exact selected characters — both views here select by row.

Typing scrolls the view to the first match; it does not move the caret. `Enter` / `⌘G` and `Esc` do. (A
query being typed is not yet a place the reviewer went, and the old behaviour spent one entry of the `⌘[`
history on every character of it.) IntelliJ's search-context filter — Anywhere / In Comments / In String
Literals and their inverses — is deliberately **not** here: IntelliJ answers it from a real lexer, and this
app's source painter is line-local by design so that it can paint a window of a 30k-line file. Built on it,
the filter would be wrong for every block comment and multi-line string. Find in Files keeps `⌥P`, which is
honest about being a heuristic.

**Find in Files' three modifiers** (`⌥M` match case, `⌥W` whole words, `⌥X` regular expression) —
IntelliJ's `Cc`, `W` and `.*`, one ripgrep flag each, with `⌥P` to drop comments
and tests as before. `⌥E` is IntelliJ's **file mask** (`find.popup.filemask`) and now takes what IntelliJ
takes: comma-separated globs with `!` to exclude, so `*Service*.java` and `*.ts, !*.d.ts` mean what they
look like. It used to reduce every entry to a bare extension — `*.ts` worked, `*Service*.java` matched
nothing and `!*.min.js` was dropped without a word. ripgrep reads the `!` itself, and a standalone HTML
review, which has no ripgrep to ask, applies the same rule in the page. With none of them on the search is what it always was: smart-case (a lower-case query
ignores case, a query with a capital in it does not) and literal. A pattern that does not compile is named
as a bad pattern rather than searched for — "no matches" for a typo in a regex is a wrong answer a reviewer
would believe — and a standalone HTML review, which has no ripgrep to ask, applies the same three
modifiers in the page.

**This file's structure** (`⌘F12`) — every symbol in the open file, indented by nesting, filtered as you
type (names only, as IntelliJ matches, and a query typed with a Korean layout still on is read as the keys
that made it). `Enter` lands on the symbol's name. The language server answers it; where there is no server
for the language, the same declaration index that backs Find Usages does, labelled as the heuristic it is.

**Endpoints** (`⌘7`) — every HTTP route the project declares, with the method, the full address and the
framework that declares it; type to filter by any of those or by file, `Enter` to jump to the declaration,
`⌘C` to copy it as a request. This is IntelliJ **Ultimate's** Endpoints tool window, and it is sourced
differently from the rest of the ports here: Ultimate is closed and the behaviour comes from JetBrains'
documentation, while the detection comes from each framework's own API — Express, FastAPI, Flask, Django, Spring, JAX-RS, Micronaut, Ktor, NestJS, Next.js, SvelteKit, Remix, Go, Rails, ASP.NET and gRPC.
Three of those declare the address in the PATH OF THE FILE rather than in a call inside it (Next.js,
SvelteKit, Remix), which no line pattern can see, so those are read from the file's own place in the tree. A controller's base path is part of the address, so a `@PostMapping` under
`@RequestMapping("/transfers")` reads as `POST /transfers` rather than as half of one, and a deprecated
endpoint is struck through as Ultimate draws it.

It is a heuristic and says so: no language server reports routes, so this reads the same indexed lines
that answer Go to Definition when no server does. Every row carries the file and line it was read from,
which is the thing that makes a heuristic checkable. The request `⌘C` writes pairs with the HTTP client
already here — paste it into a `.http` file and `⌘Enter` runs it.

**Analyze Stack Trace** (`⌘⇧S`) — paste a stack trace and every frame that names a file in this project
becomes a link to that file and line; `⌘Enter` opens the first one, which is where it blew up. The panel
prefills from the clipboard when the clipboard holds a trace, re-reads as you edit the text, and has no
parse button. A frame whose file is not here is dimmed and says which file it looked for; a line no reader
recognises renders as prose rather than being dropped.

The JVM half is a line-for-line port of IntelliJ's own `ExceptionWorker`, and it is measured against it:
`npm run stack:oracle` runs the installed IDE's parser over a corpus and `test/stack-trace.test.mjs`
asserts the port against every answer, class name and method included. Because kakapo reads more than
Java, six more readers follow it — node, python, go, ruby, rust and .NET — each measured against the
output of a real crash (`npm run stack:samples`) rather than against lines written from memory. The V8
reader is deliberately tried first: IntelliJ's claims `at Object.foo (/p/a.js:1:2)` and reads the file as
`/p/a.js:1`. Where a trace has been wrapped by mail or chat, both readings are parsed and the one that
finds more frames wins, which is how rust's `panicked at main.rs:3:9:` keeps its link.

**Thread dumps are not included.** IntelliJ's dialog does two jobs and this is the first one: frames to
read. There is no thread grouping and no deadlock detection here.

**Extend / shrink selection** (`⌥↑` / `⌥↓`) — IntelliJ's, on the chords its own Mac keymap gives them.
Each press grows the selection to the next construct that encloses the caret — the word, the argument,
the call, the statement, the method, the class — and `⌥↓` walks back down; past the innermost one the
selection clears, which is where you started. The chain comes from the language server
(`textDocument/selectionRange`), so what counts as a construct is the language's own answer rather than a
guess at braces: a request this app had the plumbing to send and had never sent. Where no server covers
the file, the key does nothing rather than selecting the wrong thing.

**Stepping by declaration** (`⌘⌥]` / `⌘⌥[`) — the next or previous declaration, which is IntelliJ's
next/previous method. Not on `⌃↓`/`⌃↑`: kakapo's shortcut table spells Command and Control the same way
(one table, both platforms), and `⌘↓` is already Edit Source. It used to sit on `⌥↓`/`⌥↑`, which
turned out to be Extend Selection's own chords on IntelliJ's Mac keymap; it moved into the bracket family,
where `⌘[`/`⌘]` already walk the cursor's history and `⌥[`/`⌥]` the patch sets.

A declaration, not every symbol a language server mentions. The servers that ship here answer
`documentSymbol` with a flat list that includes each function's own local variables and each object
literal's keys, so walking all of it is not stepping: `src/shortcuts.ts` has 557 of those and 11
declarations, and 538 of the 557 are fields of the entries in one array. The stops are every member and
type, plus everything declared at the top of the file — the last part because a kind is not a reliable
statement about what a symbol is (a TypeScript `export type` arrives as `variable`, a module-level table as
`constant`), and those are a file's landmarks.

**Go to type declaration** (`⌘⇧B`) — where the *type* of the thing under the caret is declared, rather
than the thing itself.

**Recent locations** (`⌘⇧E`) — the back/forward history as a list rather than one `⌘[` at a time, newest
first, with where you are now marked. `Enter` restores the whole position, diff side included.

**File search** (`⌘P`) — by name, with `store.ts:42` to land on a line. Not on `⌘⇧O`, which opens a
folder in a new window here — a desktop-app convention worth keeping.

**The two hierarchies** (`⌘⇧Y` calls, `⌘⇧H` types) — a tree you open a level at a time, because "who
calls this" is only half the question and the other half is "and who calls them". `⇢` expands a row, `⇠`
collapses it, and pressing the chord again flips the direction (IntelliJ's two tabs, one key). They are on
`⌘` rather than IntelliJ's `⌃` for the reason above. Where the language server has no hierarchy request,
the declaration-text heuristic answers for the languages whose syntax carries the relationship on the line
(`class Child extends Base`, `class Worker(Base):`) — and where nothing can answer, the panel says *why*
rather than looking like "nothing calls this".

**Go to super** (`⌘U`) and **go to this file's test** (`⌘⇧T`) — the second by the naming conventions the
bundled languages use (`.test.`/`.spec.`, `_test`, `test_`, a `Test` suffix), both ways, nearest directory
first, so a monorepo with twenty `thing.test.ts` opens this file's.

**Bookmarks** (`F3`, `⌘F3`) — a place to come back to with nothing to say about it. When there *is*
something to say, that is a comment, which kakapo already keeps beside the code. Numbered (mnemonic)
bookmarks too: `⇧⌥3` gives this line the number 3 and `⌥3` goes back to it from anywhere, with a number
belonging to exactly one line. On `⌥` rather than IntelliJ's `⌃` because `⌘1`/`⌘2`/`⌘9` already mean the
Files panel, the Changes panel and history. Bookmarks live in kakapo's own per-workspace state, never in
the repository.

**Find action** (`⌘⇧A`) — every command this app can run, by name, with its chord on the row. It costs
almost nothing because the commands are already data: [src/shortcuts.ts](src/shortcuts.ts) is the one table
the Settings sheet renders, the `data-keyhint`s are filled from and the dispatcher attaches to by id, so
the list is a search over it and running one is the call the keypress makes. Typing a chord finds the
action it belongs to, which is the other half of why this list gets opened. Only what the page can invoke
is offered: `⌘O` opens a folder through the OS menu and cannot be fired from here.

**Quick definition** (`⌥Space`, `⌘Y`) — the definition's own lines, in a box at the caret, without going
anywhere. `⌘B` is for when you want to be there; this is for "what does this call do" in the middle of
reading something else. A definition outside the review says where it is instead of showing an empty box.

**Code analysis** (`F1`, `⌘⇧P`, `⌘F1`, `⌘6`) — the language servers were already answering eight
questions here, and every one of them was about *where* something is. `textDocument/hover` is the ninth and
the only one that answers *what*: `F1` renders it in full (it is Markdown, and it goes through the same
renderer the source preview uses), and `⌘⇧P` takes its signature line alone. `⌘F1` reads out the problem
on the caret's line, which until now was a mouse-only tooltip.

`⌘6` is the Problems view: every problem in the project, not just in the file on screen, asked a
few files at a time and filling in as the answers land. The scope is the project rather than the review
because a reviewed file is usually broken by a file it calls, and that file is usually not in the review —
so the review's own files are asked FIRST and sort above the rest at equal severity, and what lands while
the scan is still running is what you are reading. Errors sort above warnings, `⌥E` hides everything that
is not an error, and a file no language server covers is **counted and named** rather than quietly
contributing zero — "no problems" for a scan half of which could not be checked is the one wrong answer
this list could give.

**Inspections** — the question an error answers is "does this compile", and the half of generated code worth
reviewing is the half that compiles and is still wrong. So three severities are drawn here, not two: the
weak tier, which is IntelliJ's own name for it, is where a declaration nobody reads, a line left after a
`return` and a call to something already marked deprecated arrive. tsserver publishes all three for
TypeScript and JavaScript without being asked — they were being collected and dropped at the last step —
and gopls's `staticcheck` adds the Go body of them (a comparison to a bool constant, a value assigned and
never read) now that it is turned on. clangd runs clang-tidy already. Rust reaches all three tiers through
`cargo check`: every warning a Rust reader expects — an unused binding, unreachable code, a type that does
not line up — comes from rustc rather than from the language server, which runs it as a subprocess and
publishes an empty set until it returns. A Rust file's problems therefore arrive a few seconds after the
file opens, where every other language's are there with the first paint. The mark is a grey dotted
underline and a bar in the gutter, a third silhouette rather than a third hue, and `⌥E` or `⇧⌥E` puts the
whole tier away for a review where it is in the way.

What still cannot be here is IntelliJ's own engine: *Inspect Code* over a whole project, its nullability
contracts and data-flow slicing all need a model of the program that a language server does not expose.
What this app has instead is every inspection the project's real toolchain can already run. `clippy` is one
deliberate omission: it is in the Rust bundle and it is the closest analogue of an IntelliJ inspection, but
it re-compiles the crate graph with its own lint pass — over 150 seconds on a ten-file crate against
`check`'s four — which is not a wait a reader can be put through per file.

Reading a Rust project runs its build scripts. That is not new with the checks above and not something this
app chose: a `cargo` workspace is only knowable by running `build.rs` and expanding its proc macros, which
is what rust-analyzer does to answer anything at all about Rust, including a plain jump to definition. If
you are reading unfamiliar Rust and that matters to you, the thing to skip is the Rust language server, not
the inspections.

**Not ported, and why.** *Show File Path* (`⌃⌥F12`): the breadcrumb above the source view already shows
it, permanently, and `⌥F1` reveals the file in the sidebar. The *Structure tool window*: `⌘F12`'s popup is
the reading half of it, and a docked panel is workspace furniture. *Inspect Code*, *Code Cleanup* and
*Analyze ▸ Data Flow*: all three need IntelliJ's own engine over a compiler's model — what this app has
instead is the diagnostics of the project's real language servers, which `⌘6` now collects. *Find Usages
Settings* and *Structural Search*: both are about search scopes and patterns this app has no model for.
*Live templates* and their parameter stepping: there is nothing to type into here.

**Search Everywhere** (`⇧⇧`) — IntelliJ's, ported from the shipped IDE rather than from memory. The All
tab merges recent files, file names, workspace symbols and this app's own commands into **one flat list**,
re-sorted on every keystroke by how well each row answers the query — which is what IntelliJ does now
(its grouped list model is gone; `MixedListFactory` is the only one left), and why the best answer is
always the first row whichever kind of thing it is. Each group offers fifteen rows and a trailing
`… more` adds fifteen more, which are IntelliJ's own `MULTIPLE_CONTRIBUTORS_ELEMENTS_LIMIT` and the
amount its more element fetches. An empty box lists recent files, because recent files is the one
contributor there whose pattern may be empty.

The rail beside it **is** the tab strip, in IntelliJ's order and with IntelliJ's chords: All (`⇧⇧`),
Classes (`⌥O`), Files (`⌘P`), Symbols (`⌘⌥O`), Actions (`⌘⇧A`), Text (`⌘⇧F`). `Tab` and `⇧Tab` step it and
carry what you have typed across, and a tab's own chord switches to it rather than reopening the dialog.
`⇧⇧` while All is already up widens the scope instead — in a review the narrow scope is the files that
moved and the wide one is the whole project, which is this app's reading of IntelliJ's project / everywhere
line. A query that finds nothing in the change widens by itself and says so, rather than answering "no".

**How a query matches** is IntelliJ's `MinusculeMatcher`, ported the same way and checked by running the
shipped one: `SEC` reaches `SearchEverywhereContributor`, `qop` reaches `quick-open.js`, `*` matches
anywhere, a space means "then, later, another word" (`se cont`), and the characters that answered are
marked in the row so you can see why it did. The same matcher ranks the list — IntelliJ's
`matchingDegree`, where a match at a word start outranks one in the middle of a word, so `quick` puts
`quickOpen` above `aQuickOpenThing` instead of calling them equal. It is one rule for every list in the
app: Quick Open, the structure and hierarchy views, Find Usages, the problems list and the command
palette all filter and rank through it.

A line can be written after a name in any of the spellings IntelliJ accepts — `store.ts:42`,
`store.ts:42:7`, `store.ts 42`, `store.ts#L42`, `store.ts(42,7)` — because the pattern that reads them is
its own, copied across. The double tap itself is spelled as a chord in
[src/shortcuts.ts](src/shortcuts.ts) and recognised by the one matcher, inside IntelliJ's own 300 ms
window, so it stays rebindable and there is no second place where a chord is written down.

**Not ported.** Go to Related Symbol, which in IntelliJ is framework-specific (a template and its
controller, a bean and its XML); `⌘⇧T` is the part of it that generalises to any project. And `⌘↑` opens
the sidebar at the file you are in rather than IntelliJ's breadcrumb popup — the sidebar *is* kakapo's
navigation bar, so it is the same gesture rather than a second surface for it.

## What the colours mean

Two things colour code here, and they work together rather than taking turns. The built-in tokenizer
colours by spelling — keywords, strings, numbers, comments — and on top of that the language server's
answer names what each identifier actually is: a field, a local, a parameter, a method, an enum constant,
a type alias and a type parameter each get their own, a `static` member is slanted, a deprecated one is
struck through, a mutable one underlined, a doc comment set in italic. Those are the devices IntelliJ uses
for the same distinctions. Everything a server sends is painted; punctuation and operators are left the
editor's own colour on purpose, because that is what IntelliJ's own schemes do.

The diff gets the same treatment. A changed line on the right is painted from the server's answer for the
file on disk, and an unchanged line on the left is painted from its twin on the right when the two read
the same; a line the change rewrote keeps the spelling-only colours, because the server knows nothing
about the revision it came from. Nothing already in the diff is given up for it — the marks on the
characters that differ, and the trailing-whitespace marks, survive the repaint.

## Reading a diff

The diff is side by side, with the characters that actually differ marked inside each changed line, and a
ruler down the right edge of the pane showing every change in the open file at once — where they are, how
much of the file they cover, where your comments sit, and where in all of it you currently are. Click the
ruler to go there.

Three things about what you are reading are adjustable, and two of them re-run `git diff`:

| Where | What |
| --- | --- |
| Diff menu | **Whitespace**: count every difference, ignore how much whitespace there is (`-b`), or ignore it entirely (`-w`). `⌘⇧W` cycles the three. |
| Diff menu | **Unchanged lines kept around a change**: 3, 12 (the default), 50, or the whole file. |
| Settings | **Changed lines**: colour the characters that differ, the whole line, or nothing but the gutter. |

The first two are per window, so two windows can read the same repository under different rules. The third
is a reading of markup that is always there, so it applies the moment you choose it.

**Not ported from IntelliJ's diff:** the unified (single-column) view, and rendering whitespace as visible
glyphs. The unified view is not a setting in kakapo's diff but a second shape for it — the caret model, the
row alignment, the comment anchoring and the gutter layers all read the two-column markup — so it is a
change to the review surface itself rather than an option on it, and it is not worth destabilising that for
a second way to look at the same hunk.

## Where to read first (`⌘5`)

Every other list in this window is ordered by something the change did not choose: the alphabet, the tree,
the order git printed the files in. That was the right default while a person wrote the change, because the
author had already decided what mattered and the reviewer could follow them. When an agent wrote it, nobody
decided. `⌘5` ranks the changed production files by how far the change reaches out of itself, and says why
for each one:

| Signal | What the row says, and what it is asking |
| --- | --- |
| Reach | `formatBytes: 3 of 4 callers outside this change` — the declaration that changed inside this file, how many places call it, and how many of those this review leaves untouched. The leading number on the row is that count. |
| Contained | `all 4 callers changed with it` — the same question with the opposite answer: the change took its own callers along, so this is not a place to start. |
| Unguarded | `no changed test names this file` — no test file this review touched carries this file's name, the same relationship `⌘⇧T` walks, asked the other way round. A changed test elsewhere in the tree is not a guard for this file. |
| Removal | `2 lines removed with nothing put back` — a gap this change left where no line was added. Editing a line deletes one too, so each deletion is paired against an addition at the same gap and only the unpaired ones count. |

Every row is a claim the tree can refute, which is the point: put the caret on the symbol and `⌘B`, `⌥F7`
or `⌘⇧Y` either agrees with the row or does not. Nothing here summarises the change for you — what you read
is still the code. Where a language is served by a language server the caller counts are the server's; where
it is not, the declaration index answers and the panel says so in its header rather than passing a name
match off as a semantic one.

This is kakapo's own panel rather than a port: IntelliJ has no such list, because it never had to review
a change nobody chose the order of. `⌘5` is free to take because IntelliJ spends it on the Debug tool
window (`ActivateDebugToolWindow` in `test/fixtures/intellij-mac-keymap.json`) and a reader does not run
or debug anything.

Test files and generated files are not rows: they are what the rows are measured against. Neither is
prose, because a README has no callers and no test, so every reason this panel could give about one would
be true of all prose and tell you nothing. The claim worth making about a changed document is a different
question, and it is asked by `npm test`'s own `doc-citations` gate rather than by the app: every document
the repository tracks is read, and a `path:line` citation has to land on the thing the prose named beside
it, so a declaration that moved out from under a sentence is reported with the line it moved to. A
citation that leaves the directory off is read the same way, by resolving a file name the repository
tracks exactly once. A claim
about a default or about behaviour is not asked, by that gate or by any other, and nothing in this
repository can ask it.

## HTTP requests (`.http` files)

A `.http` or `.rest` file in the repository is runnable where you read it: every request gets a `▶` in the
gutter, in the source view and in the diff, and the response lands under the request. The format is
JetBrains' HTTP Client, so the same file works in kakapo and in IntelliJ without being edited.

```http
@base = https://api.example.com

### log in
# @name login
POST {{base}}/sessions
Content-Type: application/json

{ "user": "ada", "password": "{{$dotenv.PASSWORD}}" }

> {%
  client.global.set("token", response.body.token);
  client.test("a token came back", function () {
    client.assert(response.body.token, "no token in the response");
  });
%}

### the profile it unlocks
# @timeout 5
GET {{base}}/me
Authorization: Bearer {{token}}

>> out/me.json
```

**Requests.** `###` separates them and names them (`# @name` works too, and an unnamed request is `#1`).
A bare URL is a `GET`. An HTTP version after the URL is not part of it. A long URL can be split across
indented lines that start with `/`, `?` or `&`. `GRAPHQL` posts `{query, variables}` — write the operation,
then a blank line, then the variables as JSON.

**Directives**, written as comments above the request: `@no-redirect`, `@no-cookie-jar`, `@no-log`,
`@no-auto-encoding`, `@timeout 600`, `@connection-timeout 2 m` (`ms`/`s`/`m`, seconds by default). Both
timeouts become one deadline, the larger of the two: there is no hook between connecting and reading to
enforce them separately, and a deadline shorter than either was asked for would be wrong.

**Bodies.** Inline, or `< ./body.bin` to send a file's bytes, or `<@ ./body.json` to substitute its
`{{variables}}` first. `multipart/form-data` parts are assembled from the `--boundary` blocks; a part with a
`filename=` is sent as that file's bytes, and one without it sends the file's text as the field's value. A
part whose content contains the boundary, or whose header value contains a line break, is refused rather
than sent: either one adds parts the file does not have, and the content can be a file or a captured
response value rather than something you wrote. Give `Content-Type` a longer boundary if you hit this.

**Variables.** `@name = value` in the file, `http-client.env.json` and `http-client.private.env.json`
(looked for beside the requests as well as at the repository root, nearer file wins), the `$shared` section
every environment sits on, `{{$dotenv.NAME}}` from a `.env`, `{{$env.NAME}}` from the process, and a dotted
name as a JSONPath into a variable holding JSON (`{{client.host.url}}`). Dynamic: `$uuid`, `$timestamp`,
`$isoTimestamp`, `$randomInt`, `$random.integer/float/alphabetic/alphanumeric/hexadecimal/email/uuid`,
`$projectRoot`, `$historyFolder`. A named response is readable too —
`{{login.response.body.$.token}}`, `.headers.Location`, `.status`. An unresolved `{{name}}` stops the
request and says which name, instead of sending the text and getting back a scheme error.

**Scripts.** `< {% … %}` before a request, `> {% … %}` or `> ./handler.js` after it, with IntelliJ's API:
`client.global`, `client.test`, `client.assert`, `client.log`, `client.exit`, `response.status/body/
contentType/headers`, `request.body/url/headers/method/variables/environment`, `jsonPath`, `xpath`,
`crypto.sha1/sha256/md5` and `crypto.hmac.*`, `await sleep(ms)`, and the dynamic variables as plain
identifiers. Test results and `client.log` output are shown with the response — a handler that asserted
and passed says so.

They run in the review window, which Electron gives kakapo sandboxed and without node integration: a
handler has no `require`, no `fs` and no `process`, and nothing runs until you press `▶` on a request whose
text is in front of you. Reading a repository should not run it.

**Saving.** `>> out.json` writes beside an existing file (`out-1.json`); `>>! out.json` overwrites.
`{{$historyFolder}}` resolves to kakapo's own app-data mirror — it never writes kakapo's state into the
repository you are reading. The cookie jar lives there too, in IntelliJ's readable
`# domain path name value date` format.

**Running other files.** `run ./smoke.http` runs every request in that file, `run #login` runs one by
name (searched here first, then through whatever this file `import`s), and
`run ./other.http#login (@host = https://staging.test)` overrides variables for that call alone. A file
that would run itself is stopped and says so.

**Collections.** A variable holding a JSON array makes a request a loop: `@ids = [1, 2, 3]` with
`GET {{base}}/items/{{ids}}` sends three requests, and a handler reads `request.iteration()` to know which
one it is in.

**Script modules.** A handler may `import` from a `.js` file beside it, in any of the ES6 forms (named,
default, namespace, renamed), and those modules may import each other. They run in the same sandbox as the
handler: no `require`, no `fs`, no `process`.

**Client certificates.** `SSLConfiguration` in `http-client.private.env.json` — `clientCertificate`,
`clientCertificateKey`, `verifyHostCertificate` — is honoured. The certificate is read in the main
process, from inside the review, and never passes through the page. A key with a passphrase is refused by
name: IntelliJ asks for it interactively and kakapo has nowhere to ask.

**Not ported.** gRPC (it needs a protobuf runtime, and this CLI carries no runtime dependency it has no
review reason for), OAuth2 `Security.Auth` flows, `@use-os-credentials` (recognised as a directive, but
there is no OS credential store to hand to a request), `$exampleServer`, the full Java Faker generator set
(the common ones are there; an unimplemented one is reported by name), and importing a `curl` command —
kakapo never writes to the file you are reading, so there would be nowhere to put it. WebSocket runs the
messages a file lists and shows the exchange; it is not IntelliJ's live console.

## Git history

`⌘9` opens the repository's read-only histories. It never changes anything: there is no commit, push,
rebase, checkout or stash-apply here, because the thing kakapo is for is reading a change someone (or
something) already made.

**Three kinds,** switched in the bar: **Commits** (the log, as a graph with branch lanes and ref chips),
**Reflog** (where `HEAD` has been — the one view that still holds a commit a reset or a rebase dropped),
and **Stashes**. A row from any of them opens in the main review surface, with the diff, the navigation and
the comments you already have; a stash opens against its first parent, which is where `HEAD` was when it
was made.

**Filters are applied by git,** not by hiding rows that are already on screen: author, path, a branch,
tag or revision to walk instead of all of them, changed code (git's pickaxe), a date range, the message, and
current-branch-only against every branch. The distinction
matters — a page holds a few hundred commits, so filtering within it answers "no commits by Ada" when what
it means is "none in the last few hundred".

**Go to a commit.** Type a hash, a branch, a tag or `HEAD~3` into the search box: if it names a commit, the
strip offers to open it even when it is nowhere in the current page. Anything that names nothing stays an
ordinary message filter. `⌘C` copies the selected commit's hash.

**One file, one line.** `⌥Enter` on a file in the sidebar shows that file's history, followed through its
renames. Right-clicking a line number shows the blame for the file in the gutter — date and author, tinted
by age — and clicking an attribution opens the commit that wrote that line. Right-clicking a line number
with history open scopes the list to that single line (`git log -L`), so you see only the commits that
actually changed it.

**Compare two commits.** Shift-click (or `⇧↑↓`) two rows and open the range: every change between those two
patch sets, in one review. `⌥A` / `⌥U` / `⌥C` do the branch-level version of the same question — see
[Choosing what to compare](#choosing-what-to-compare).

## Bundled language servers

| Language | Analyzer | Runtime shipped with it |
| --- | --- | --- |
| TypeScript / JavaScript | `typescript-language-server` | Electron's Node host |
| Python | Pyright | Electron's Node host |
| Go | `gopls` | Go SDK |
| Rust | `rust-analyzer` | Cargo, Rust stable, `rust-src` |
| C / C++ | `clangd` | Platform-native clangd |
| Java | Eclipse JDT LS | Temurin JDK 21 |
| Kotlin | JetBrains Kotlin LSP | Dedicated JetBrains Runtime |
| Ruby | Sorbet | Platform-native Sorbet |
| PHP | Phpactor | Static PHP 8.4 runtime |

A packaged build always prefers its own bundle and never searches your shell `PATH`; only an explicit `KAKAPO_LSP_<LANGUAGE>` executable overrides it. A binary from inside the repository you are reading is **not** a candidate unless you set `KAKAPO_LSP_PROJECT_SERVERS=1` — reviewing a repository should not run that repository's code, and the analysis prewarm starts a server without being asked. Packaging fails unless all nine bundles exist *and* return real cross-file definitions. Unsupported languages, or a server that can't answer, fall back to a regex index that says so in the results.

Semantic quality still depends on project metadata: Maven/Gradle for Java and Kotlin, `Cargo.toml` for Rust, `go.mod` for Go, `compile_commands.json` for large C/C++, Composer autoload for PHP. Analysis caches and the JDT/Kotlin workspaces are kept in temp/app-data, never inside your repository.

## What the agent writes back

The review thread is a file the agent appends to, and it carries its own instructions in the lines that
begin `#`: the next free id, how to reply, how to leave a note, and that the lines already there are never
rewritten. Nothing has to be taught the format — the file states it.

```jsonl
{"id":4,"re":3,"by":"agent","text":"Because nothing calls `renderNote` with another suffix yet."}
{"id":5,"by":"agent","kind":"note","path":"src/render.ts","line":8,"text":"Two callers wanted a different suffix."}
{"id":6,"by":"agent","kind":"note","role":"key","group":1,"title":"Why the suffix moved","path":"src/render.ts","line":8,"text":"..."}
```

A record with `re` is an **Answer** and is drawn under the comment it answers, so a question asked with `?`
is answered where it was asked instead of in a chat window somewhere else. A note of the agent's own is a
**Why** card: the paragraph that would otherwise be in a commit message nobody opens, standing on the line
it is about. `title` is its headline, `"role":"key"` marks it **Key**, and `group` is a reading order —
grouped notes are walked first, in the order they were appended, ahead of comments that sit higher up the
file.

The body is Markdown. A fenced `mermaid` block is drawn as a diagram inside the card, and a bare file name
in the prose — `util.ts` — becomes a chip that opens that file.

Answers arrive while you are reading: a desktop notification names the first line of what the agent wrote,
and clicking it reveals that comment.

## Where state lives

Review threads sit in the repository's own Git directory:

```text
.git/worktrees/<name>/kakapo/comments.jsonl   # this worktree's review conversation
.git/kakapo/knowledge.jsonl                   # the agent's own notes, shared by every worktree
```

The split is what each one is for. A conversation about a change belongs to the branch that change is on;
what the agent worked out about the code outlasts it, so a standalone note is moved to the shared file on
the next write and a sibling worktree opens with it already there. A note whose file does not exist in
that worktree is left out rather than shown against nothing.

Everything else is mirrored per absolute workspace path under the OS app-data directory — for `/Users/me/repos/acme/turtle` on macOS:

```text
~/Library/Application Support/Kakapo/workspaces/Users/me/repos/acme/turtle/
├── state.json
├── perf/
└── review/app-review.html
```

Paths are readable, not hashed. A repository root, a package inside it and a separate worktree can all be open at once with independent state.

## Development

```bash
npm install
npm run lsp:install
npm run build
npm run lsp:smoke
npm test
npm run smoke
```

`npm run mermaid:smoke` is separate on purpose. Mermaid's `render()` measures text through `getBBox`, which
jsdom does not implement, so whether a diagram actually lays out can only be answered in the real app — it
opens a window for about twenty seconds, and needs no Kakapo already running from this checkout.

Review another repository with a local build:

```bash
npm run dev -- --cwd /path/to/repository
```

Build the app and the installable disk image:

```bash
npm run dist:mac:dmg
```

That bundles the language servers, builds, packages the Apple Silicon app, runs the bundled-server smoke test and writes `release/Kakapo-<version>-arm64.dmg`. kakapo is packaged for macOS on Apple Silicon only.

Measure performance with `npm run benchmark` (`-- --files 5000 --changed 200 --lines 120` for a larger synthetic repo).

`npm run index:bench -- <path…>` measures the other half: what opening a window costs before anything is
drawn. It splits a project index build into walking, reading, hashing, scanning and writing the symbol
store, for a cold run, a warm one, a sibling git worktree and a tree with files edited under it — and it
fails when a served index differs from a scanned one, so it is a correctness gate as much as a
measurement. The symbol store is shared by every worktree of a repository, which is why a second worktree
opens on what the first one scanned.

Tests run against real temporary Git repositories and the built `dist/`, covering diff, search, comments, history, LSP fallback, state persistence and the Electron layout. Two checks go further than the suite can: `npm run mermaid:smoke` and `npm run nav:smoke` launch the real app and drive it over the Chrome DevTools Protocol — real key events, the real language server, and `getComputedStyle` on what was drawn. That is where a structure list with no nesting (tsserver answers in the flat symbol shape) and a bookmark mark that painted nothing (`attr()` on a pseudo-element reads the cell's attributes, not the row's) were caught; neither is visible to jsdom. Set `KAKAPO_SMOKE_SHOTS=<dir>` to keep screenshots from a run. The user-visible flows are listed in [test/USER_FLOWS.md](test/USER_FLOWS.md).

## Design principles

- Trust the real diff over a chat summary.
- Separate confirmed impact from candidates worth checking.
- Keep review evidence next to its file and line.
- Keep state local, in plain Markdown / JSON / JSONL.
- Stay independent of any single AI, editor plugin, worktree strategy or hosting service.

## License

MIT
