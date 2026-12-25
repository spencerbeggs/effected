---
"@effected/git": patch
---

## Bug Fixes

- The `body-max-line-length` and `footer-max-line-length` rules of `CommitRules` now skip a line that holds an `http://` or `https://` URL, and a trailer line ending in an email address in angle brackets, as commitlint does
- When git cannot be started, `GitCommandError.detail` and the Debug transcript now quote git's redacted arguments in place of the platform's shell-quoted command line. A config value or URL password that holds a quote or a backslash, or a very short config value, no longer appears there
