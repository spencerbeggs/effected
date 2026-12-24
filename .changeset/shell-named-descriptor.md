---
"@effected/shell": minor
---

## Breaking Changes

- `ShellRedirection` has a new field, `variable`: the name in `{fd}<file`, or `None`. Code that builds a `ShellRedirection` must pass it

## Bug Fixes

- `{fd}</dev/null git push` is a `git` command. The parser took `{fd}` for the command name, so a guard that looked for `git` missed it. The same holds for any redirection and for an array element, such as `{a[0]}>out`
