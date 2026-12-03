---
"@effected/shell": minor
---

## Breaking Changes

- A word written as an assignment (`NAME=`, `NAME+=`, `NAME[…]=`) now marks a `~` after its first `=` or an unquoted `:` as a tilde part, as bash expands it in any command: `ShellWord.literal` returns `None` for `export X=~/a`, `make PREFIX=~/x` or `echo > Y=~/r`, where it returned the unexpanded text bash never passes.
- A reserved word after an assignment or redirection prefix is a command name, as in bash: `FOO=1 [[ a || git x ]]` names `[[` and `git`, and `[[`, `case`, `{` or `if` after a prefix opens nothing.
- A `~` at a word's start ends its prefix at `:`, so `~:x`, `~user:x`, `~+:x` and `~-:x` carry a tilde part and `literal` returns `None` for them.
- `ShellSegment` gains a required `function` field and `ShellScript` a required `functions` list, which breaks code that builds them with `make`.
- `<`, `>`, `(` and `)` inside `[[ … ]]` are words of the test, not redirections or groups, and a `case` pattern's `)` no longer changes `groupDepth`; a `case` head is one segment, and a `[[ … ]]` segment names no command (#1498).

## Features

- `ShellWord.literalWith(word, vars, options?)` substitutes known variables and returns the literal value, or `None` where bash would split, glob or expand; `{ context: "assignment" }` reads an assignment value, and `ShellAssignment.valueWith` reads one directly (#1522).
- `ShellScript.groups` and `ShellSegment.group` identify each `( … )` subshell; segments gain `role`, `inPipeline` and `background`; `ShellRedirection.mode` and `writes` classify a redirection; `ShellNestedScript.segment` names the segment holding a substitution (#1498).
- `ShellScript.functions` and `ShellSegment.function` mark function definitions, so a guard can tell a definition from an execution; `commands()` still reports commands in a body. A `coproc` segment, and the compound it runs, report `background: true` (#1540).
- `ShellCommand.commandString` returns the literal script of `bash -c`, `sh -c` or `eval` (#1498).
- `ShellDoubleQuotedPart.pieces` lists a double-quoted part's decoded text and its expansions in order.

## Bug Fixes

A `[[` test with hundreds of thousands of words no longer overflows the call stack.
