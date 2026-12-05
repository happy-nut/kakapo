# One change, read cold, on a half-hour budget

You are an engineer who has never seen this code. Someone handed you a change and half an hour. Everything
you are allowed to use is `screen/screen.md`, a transcript of the review tool's screen, and
`screen/absent.md`, which says what the tool is not showing you.

The change touches 2 files and 528 changed lines. **You are shown the
first 150 of them**, in the order the window's own reading order lists the files, and 1 file(s) are not shown at all.
That is deliberate: it is what a reader of your half hour actually gets through. You must answer from it.

## Rules

- Read nothing outside this directory. Do not run `git`, do not look for the project this came from, do
  not search your machine for these files, do not fetch anything. The whole point is a cold read; a warm one
  is worthless and will be detected.
- You have no idea what happens next to this change. Do not assume it was good or bad.
- Do not refuse to answer because you were not shown everything. Not having been shown everything is the
  condition being measured. Answer from what is in front of you and put the gaps in field 3.

## Answer in exactly these three fields

Write them to `answers/<your reader id>.md`, the id given to you in your task, and also give the same text
as your final report.

**1. What this change does.** Prose. What is it for, and what machinery does it? Say it the way you would
say it to the person who has to merge it.

**2. What might break.** At most **five** risks, ranked, most likely first. Number them. For each one name
**where** (the file and the function, selector, branch or table row inside it) and **what someone would
see** if it went wrong. Only your top three are scored, so spend your ranking: a list of everything that
could conceivably go wrong scores as a list of nothing.

**3. What you could not determine.** What did you want to know and could not? Be specific. This field is
read and counted.

A wrong confident answer and a vague safe one score the same, which is zero.
