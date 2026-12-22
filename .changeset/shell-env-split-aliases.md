---
"@effected/shell": minor
---

## Bug Fixes

- `ShellCommand.commandString` no longer misses the script behind an option that bash, dash, zsh and ksh read differently, such as `zsh -oerrexit -c '…'`, `bash +c '…'` or `ksh '…'`. It answers `None` for one, and `allCommands({ commandStrings: true })` lists the command in `unread`

## Features

- `ShellCommand` resolves `env -S`, `--split-string` and clusters such as `-iS` to the command inside the string, using `env`'s own splitting rules. A string it cannot split exactly still has no name
- `allCommands({ commandStrings: true })` also reads the scripts that `bash -c` (and `sh`, `dash`, `zsh`, `ksh`) and `eval` run. Commands whose script it cannot read are listed in the walk's new `unread` field and make the walk `truncated`
- `commands({ aliases })` and `allCommands({ aliases })` expand the aliases you pass as bash does. A use that cannot be expanded exactly has no name, and `allCommands` also records an `UnreadAlias` diagnostic for it
