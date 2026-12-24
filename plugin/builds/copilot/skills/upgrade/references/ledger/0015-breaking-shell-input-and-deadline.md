---
id: "0015"
title: "shell: read a shell's input, hold a deadline, split an env -S string"
kind: breaking
shows: typed
applies:
  "@effected/shell": ">=0.7.0"
detect: ["@effected/shell", "allCommands\\(", "ShellTruncation"]
exclude: ["*.md"]
closes: ["#1791", "#1811"]
changesets: ["shell-input-and-stop", "shell-named-descriptor"]
---

- Handle `"stopped"` in a `switch` that covers every `ShellTruncation.reason`. Only a walk given `shouldStop` answers it.
- In a guard over untrusted commands, replace `commandStrings: true` with `shellInput: true`, which includes it. Without it `bash <<< 'git push'` and `curl … | sh` are a bare `bash` and `sh`, and nothing says a script went unread. It refuses more: a pipe into a shell and a bare `bash` make the walk `truncated`.
- Remove a hand-written reader of here-strings and heredocs, and replace a copy of the `env -S` splitter with `ShellCommand.splitString`.
- Pass `shouldStop` where the guard has a time limit, in place of a low `maxDepth`.
- Pass `variable` where a test builds a `ShellRedirection` by hand (`Option.none()` for a plain one). Remove a guard's own handling of `{fd}<file git push`: the command is now `git`.
