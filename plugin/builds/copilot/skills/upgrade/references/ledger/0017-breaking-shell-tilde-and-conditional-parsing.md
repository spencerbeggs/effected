---
id: "0017"
title: "@effected/shell: assignment-word tildes, [[ ]] operators and case patterns parse as bash does"
kind: breaking
shows: behavioural
applies:
  "@effected/shell": ">=0.4.0"
detect: ["ShellWord\\.literal|ShellScript\\.(parse|segments)|groupDepth"]
closes: [1498]
changesets: ["shell-analysis-gaps"]
---

Three parses changed to match bash 5.3. A guard built on the old shapes keeps compiling and decides differently.

- A word written as an assignment (`NAME=`, `NAME+=`, `NAME[…]=`) marks a `~` after its first `=` or an unquoted `:` as a tilde part, in any command: `ShellWord.literal` returns `None` for `export X=~/a`, `make PREFIX=~/x` or `echo > Y=~/r`, where it returned text bash never passes. A guard that refuses on `None` now refuses these words; one that compared the literal must handle `None`.
- Inside `[[ … ]]`, `<`, `>`, `(` and `)` are words of the test: no redirection is reported for `[[ $a > $b ]]`, and the test's segment names no command (its `role` is `"conditional"`).
- A `case` pattern's `)` no longer changes `groupDepth`, and the `case` head is one segment; pattern segments have `role` `"casePattern"` and name no command.

Re-run the project's shell-guard tests, and prefer the new `ShellSegment.group` and `ShellRedirection.writes` over depth or operator arithmetic.
