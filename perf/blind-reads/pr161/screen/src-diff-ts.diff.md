# src/diff.ts

708 lines — +0 −5.
`+` is added, `-` is the line the base revision had there, a blank mark is unchanged.

```
        ⋯ 24 unchanged lines folded ⋯
     25 │ // shows up as re-read cost.
     26 │ type SourceContentEntry = { mtimeMs: number; size: number; content: string; signature: string };
     27 │ // ponytail: one global budget, evicting oldest-first. Enough to hold the workspace you are actually in, which
     28 │ // is what the watch path needs; per-root budgets only if alternating two huge repos shows up as re-read cost.
     29 │ const sourceContentCache = new ByteBudgetCache<SourceContentEntry>(64_000_000, (entry) => entry.content.length);
     30 │ 
-       │ // Diagnostics for the cache above, so the budget is observable rather than a claim in a comment.
-       │ export function sourceContentCacheStats(): { entries: number; bytes: number; limit: number } {
-       │   return sourceContentCache.stats();
-       │ }
-       │ 
     31 │ export function readUnifiedDiff(options: {
     32 │   base?: string;
     33 │   // Right/new side. When set, the review compares two revisions A..B (base vs target) instead of
     34 │   // base-vs-working-tree — used to review already-committed/merged patch sets. base is required here.
     35 │   target?: string;
     36 │   staged: boolean;
        ⋯ 672 unchanged lines folded ⋯
```
