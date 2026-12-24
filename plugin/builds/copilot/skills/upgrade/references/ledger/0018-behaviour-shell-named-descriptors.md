---
id: "0018"
title: "shell: {fd}<file is a redirection, not the command's name"
kind: behaviour
shows: behavioural
applies:
  "@effected/shell": ">=0.7.0"
detect: ["@effected/shell"]
exclude: ["*.md"]
closes: ["#1811"]
changesets: ["shell-named-descriptor"]
---

- `{fd}</dev/null git push` is a `git` command, where the name was `{fd}`. Add it to a guard's tests, and remove the guard's own handling of it.
- Check that a guard refuses a command that has arguments and no name. One with neither runs nothing (`FOO=1`, `> out`), so leave it allowed. `env -u {fd}<file git push` and `{a[$i]}<file git push` have arguments and no name, because the shells disagree on what runs or the parser cannot tell.
- Make a guard that refuses `a[x]=1` refuse a redirection whose `variable` has a name in its subscript (`{a[x]}<file`). Both run what `x` holds.
