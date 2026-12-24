---
"@effected/shell": minor
---

## Breaking Changes

- `ShellRedirection` has a new field, `variable`: the name in `{fd}<file`, or `None`. Code that builds a `ShellRedirection` must pass it

## Bug Fixes

- `{fd}</dev/null git push` is a `git` command. The parser took `{fd}` for the command name, so a guard that looked for `git` missed it. The same holds for any redirection and for an array element, such as `{a[0]}>out`
- A command has no name when shells disagree on which word runs, as in `env -u {fd}</dev/null git push`, where bash 5.3 runs `push` and bash 3.2 runs `git`
- A command also has no name when a word in it may be a descriptor whose subscript holds a `$` or a backtick, as in `git {a[$i]}</dev/null push`. A shell or `eval` that loses its name so is still in `unread`, and its walk is `truncated`
