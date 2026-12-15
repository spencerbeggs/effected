---
id: "0064"
title: "git: GitCommandError, SigningFailedError and GitFixtureError messages no longer carry what git printed, an untrusted-mode refusal's message is its display sentence, and messageWithOutput renders the output on request"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.47.0"
detect: ["GitCommandError", "SigningFailedError", "GitFixtureError", "ErrorText\\.(describe|of)\\(", "Fmt\\.(describe|errorText)\\(", "Cause\\.squash", "[(,][[:space:]]*[A-Za-z_]+\\??[[:space:]]*:[[:space:]]*\\{[[:space:]]*(readonly[[:space:]]+)?message\\??[[:space:]]*:[[:space:]]*string"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-messages-drop-child-output"]
closes: [1678]
---

`@effected/git` keeps git's output off the `message` of its three errors. A message is what every log line, span exporter and report renders, and git's `stderr` can quote file names, remote addresses and file contents. Nothing in the types moves; only a run or a test that reads the text finds it.

- **`GitCommandError.message`** names the redacted arguments, the working directory and the exit code, with the `access` reading when there is one. When git did not run, or its answer could not be used, it is the output-free `display` sentence. It never includes `stderr` or `detail`, where it used to end with git's stderr.
- **An untrusted-mode refusal** (a `GitCommandError` with `reason` set) now has `display` as its message. It used to be `detail`, which named the refused config keys. The keys stay on `keys`. A refusal has no `stderr`, so its `messageWithOutput()` is the display sentence followed by `detail`. For a `"repository-config"` refusal, `detail` names the keys.
- **`SigningFailedError.message`** names the working directory and no longer includes git's `stderr`.
- **`GitFixtureError.message`** (from `@effected/git/testing`) names the step and the directory. A `git-failed` step's `stderr` and a `trace-unreadable` step's decode failure are left out.
- **`messageWithOutput()`** on each of the three renders the `message` followed by the last 2000 characters of git's `stderr`, or of `detail` when `stderr` holds no text: the shape `@effected/commands` errors render.

Check each match:

- **Code that matches on or displays git's text through `message`** (an `includes`, a regex, a log line, a summary, a `catchTag("GitCommandError", ...)` handler that writes `error.message`) reads `error.stderr` or `error.detail`, or calls `error.messageWithOutput()`. Put that line in your own log, never in a span or in an error message a span records.
- **Code that reads `message` off whatever a git call failed with, without naming a git error class.** These are the exposures the class names miss. A mapper typed against a structural `{ message: string }` (an `Effect.mapError(fail(spec, op))` helper), a `Cause.squash(cause)` followed by `.message`, and `ErrorText.describe`, `ErrorText.of`, `Fmt.describe` or `Fmt.errorText` at a CLI, MCP or LSP edge all read `message`. Each now gets the output-free text. Where the edge needs git's text, call `messageWithOutput()` on a value that offers it. Follow each hit to see whether a git failure reaches it.
- **A comment or a scrub that assumes `message` carries stderr** (a redaction pass over `error.message` before it reaches a model or a workflow log) can drop that assumption; keep the scrub where you now write `messageWithOutput()`.
- **A test asserting the old message text**, an untrusted refusal's message naming its keys included, asserts on the new text, on `display`, or on `stderr` and `keys`.
- **A hit that only constructs an error for a double, or branches on `kind`, `reason` or `exitCode`,** is unaffected.

Check each shape against the installed `.d.ts`.
