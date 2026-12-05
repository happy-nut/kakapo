# What this material does not have

It is a stand-in for one tool's screen, derived from the change itself with git. The tool it stands in for
also shows things this file cannot, and you should not assume you have them:

- no ranking of the files by anything (they are in path order, which means nothing);
- no caller counts, no "find usages", no go-to-declaration, no symbol index — if you want to know who calls
  a function you changed, you cannot look;
- no author column, no blame, no history of these lines;
- no base-revision label, no branch, no commit message, no pull-request description;
- no compiler or language-server diagnostics, no test results, no run of anything;
- no semantic colour: an identifier is not marked as a type, a parameter or a constant;
- unchanged runs longer than 20 lines are folded, and files the change did not touch are not here at all.

Where you needed one of these, say so in field 3. That field is read.
