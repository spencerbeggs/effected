---
id: "0246"
title: "lsp: a failed LspStdio.launch fails with an error named LaunchFailedError"
kind: breaking
shows: behavioural
applies:
  "@effected/lsp": ">=0.18.0"
detect: ["(^|[^A-Za-z0-9_]|[\\\\][bnrt])LaunchFailed([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `LspStdio.launch` reports a server's failure on stderr and then fails with an error of its own, typed as `Error`. The `name` of that error is `"LaunchFailedError"`, where it was `"LaunchFailed"`. Its message, `the language server failed (exit N)`, and its exit code are unchanged.
- The package does not export the class, and the compiler reports nothing. You hold the name only where you compare `error.name` or `error.constructor.name`, or match the printed error, such as `LaunchFailed: the language server failed`, in a test, a log filter or a script.
- A span of your own around `LspStdio.launch` records the name too, so an alert or a dashboard may query `LaunchFailed` as the type of the exception. Such a query often lives outside the repository, where no pattern finds it.
- The pattern also matches `McpStdio.launch` of `@effected/mcp-kit`, whose error has its own class of the name `LaunchFailed` and keeps it, and any name of your own. Change a hit only where the error comes from `LspStdio.launch`.
