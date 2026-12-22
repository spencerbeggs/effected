---
"@effected/shell": minor
---

## Features

- `ShellCommand` resolves `env -S`, `--split-string` and clusters such as `-iS` to the command inside the string, using `env`'s own splitting rules. A string it cannot split exactly still has no name
- `allCommands({ commandStrings: true })` also reads the scripts that `bash -c` (and `sh`, `dash`, `zsh`, `ksh`) and `eval` run. Commands whose script it cannot read are listed in the walk's new `unread` field and make the walk `truncated`
- `commands({ aliases })` and `allCommands({ aliases })` expand the aliases you pass as bash does. A use that cannot be expanded exactly has no name, and `allCommands` also records an `UnreadAlias` diagnostic for it
