---
id: "0010"
title: "mcp-kit: a stdio server whose stdout failed exits 1, and a line that is not UTF-8 is refused"
kind: behaviour
shows: behavioural
applies:
  "@effected/mcp-kit": ">=0.26.1"
detect: ["McpStdio\\.(layer|teardown|launch)"]
exclude: ["*.md"]
changesets: ["mcp-kit-stdio-4-2-2"]
---

- On Effect 4.2.2, `McpStdio.teardown` passes on the exit code 1 core gives a session whose stdout failed. The earlier version turned it into 0. Stdin EOF, SIGINT and SIGTERM still exit 0. The same now holds when the reply that cannot be written is the kit's own answer to a malformed line, which used to leave the server running. Expect a supervisor that restarts on a non-zero code to restart such a server.
- `McpStdio.layer` answers a stdin line that is not valid UTF-8 with a `-32700` parse error, on every Effect version it accepts. It read the invalid bytes as U+FFFD and served the line.
- The 16 MiB cap on a stdin line counts bytes, so a line of mostly non-ASCII text reaches it sooner.
