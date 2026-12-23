---
"@effected/shell": minor
---

## Breaking Changes

- `ShellTruncation.reason` has a new value, `"stopped"`. It appears only in a walk given `shouldStop`, but a `switch` that covers every reason must handle it

## Features

- `allCommands({ shellInput: true })` reads the script a shell is given on standard input, along with command strings. A literal here-string or heredoc is parsed (`bash <<< 'git push'`, `bash -c sh <<< 'git push'`), and a shell whose input is not known (`curl … | sh`, `bash <(curl …)`) goes in `unread`, which makes the walk `truncated`
- `allCommands({ shouldStop })` asks a function before each nested script whether to end the walk, so a caller can hold a deadline. A walk it stops is `truncated`
- `ShellCommand.splitString(text)` splits a string into words as `env -S` does, or answers `None` when `env` would reject it
