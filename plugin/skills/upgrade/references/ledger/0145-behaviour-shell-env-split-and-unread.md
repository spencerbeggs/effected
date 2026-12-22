---
id: "0145"
title: "shell: env -S resolves to its command, and a walk lists the command strings it could not read"
kind: behaviour
shows: behavioural
applies:
  "@effected/shell": ">=0.6.0"
detect: ["split-string", "ShellCommandWalk\\.make\\(", "allCommands\\(", "commandString\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["shell-env-split-aliases"]
closes: [1781]
---

- **Where a guard or a test expects `env -S '...'` to have no name**, it now has the name of the command inside the string. A string that cannot be split exactly still has none, so keep refusing a command with no name.
- **Where you build a `ShellCommandWalk` yourself**, add the required `unread` field.
- **Where you loop over `ShellCommand.commandString` to follow `bash -c` and `eval`**, call `allCommands({ commandStrings: true })` instead and delete the loop. Do not keep both, or each script is read twice. Refuse a walk that is `truncated`: that now covers a script it could not read.
- **Where you know the user's aliases**, pass them as `aliases` to `commands` or `allCommands`.

Check each shape against the installed `.d.ts`.
