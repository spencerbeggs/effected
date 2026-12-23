---
"@effected/ai-plugins": patch
---

## Documentation

- The `upgrade` skill's ledger records Effect 4.2.2: what changes in types, atoms, equality, MCP servers and CLI help, and the `@effected/facts` and `@effected/mcp-kit` versions to take with it
- The `effect` skill's `reactivity` page makes derived atoms not lazy. Without that, a batch leaves them stale and early cutoff is lost
- The `effect-cli-and-mcp` skill describes the stdin guard and the exit code of a server whose stdout failed
- The `effect` skill's module index lists `Assert`, `Spy`, `Crc32`, `Crc32c` and `Fnv1a`
- The `effected-packages` and `actions` skills cover `WorkflowArtifact`, `GitCommit.readTree` and `GitHubIssue.labelOption` in `@effected/github`
