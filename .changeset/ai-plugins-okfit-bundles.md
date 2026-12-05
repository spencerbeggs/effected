---
"@effected/ai-plugins": patch
---

## Documentation

* The package references and construct tables for `kit`, `cli-kit`, `git`, `files`, `mcp-kit`, `commands`, `yaml`, `bundler` and `plugin` describe the new APIs: untrusted-text treatments, `CliPath`, `MultiSelect` footers and sections, `McpResourceSet`, the `git` conflict-marker subpath, and the `plugin` testing entry
* The `effect-cli-and-mcp` skill covers presentation, prompts and screens, MCP resources and MCP testing; the `effect` and `effect-testing` skills gain notes on errors and causes, fiber-local state, service edge cases, OTLP export and false greens
* The `upgrade` skill's ledger gains entries 0044 to 0062 for this release: the `cli-kit` text treatment, diff markers and `GlyphSet` breaks, the `yaml` parser and lint-fix breaks, `revParse`, the lock-record rule, `BuildJournal.pathAt`, the `spawn_failed` metric value, the typed root command, and the surfaces to adopt. Two notes on reading typed `AtomicFile` errors and Effect language-service warnings arrive as new entries, since the entries they extend are already released
