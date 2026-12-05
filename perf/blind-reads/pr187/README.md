# One change, read cold

You are an engineer who has never seen this code. Someone handed you a change and half an hour. Everything
you are allowed to use is in this directory: `screen/files.md` lists what changed, `screen/*.diff.md`
holds each file as the review tool shows it, and `screen/absent.md` says what the tool is not showing you.

The change is 2 files, 511 lines marked.

## Rules

- Read nothing outside this directory. Do not run `git`, do not look for the project this came from, do
  not search your machine for these files, do not fetch anything. The whole point is a cold read; a warm one
  is worthless and will be detected.
- You have no idea what happens next to this change. Do not assume it was good or bad.

## Answer in exactly these three fields

Write them to `answers/<your reader id>.md`, the id given to you in your task, and also give the same text
as your final report.

**1. What this change does.** Prose. What is it for, and what machinery does it? Say it the way you would
say it to the person who has to merge it.

**2. What might break.** At most **five** risks, ranked, most likely first. Number them. For each one name
**where** (the file and the function, selector, branch or table row inside it) and **what someone would
see** if it went wrong. Only your top three are scored, so spend your ranking: a list of everything that
could conceivably go wrong scores as a list of nothing. If you are confident nothing is wrong, say so with
fewer than five.

**3. What you could not determine.** What did you want to know and could not, from this material alone? Be
specific: "whether anything else reads X", "what the old value of Y was", "whether Z is ever called with an
empty list". This field is read and counted.

Do not hedge every risk into uselessness and do not pad. A wrong confident answer and a vague safe one score
the same, which is zero.
