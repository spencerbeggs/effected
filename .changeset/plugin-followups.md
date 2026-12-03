---
"@effected/ai-plugins": minor
---

## Features

- The `effected-tool` TSDoc pages say what the build emits for `@internal` and how `stripInternal` strips it (#1532).
- The git and testing pages show strict untrusted mode refusing fixture remotes and the network-remote fixture that serves it (#1516, #1515), and that a scripted spawner must return git's real stderr.
- The upgrade ledger's entries take an `exclude` list for `detect`, and its first step says how to find `--base` when the catalog already moved; the developer, reviewer and action agents can read changesets and vendored repos through savvy-mcp (#1519).
- The reviewer reports simplifications as findings when edits are forbidden (#1509).
- The testing skill covers stream doubles `Console` cannot write to, faulting a handle's `sync`, `Arbitrary.all` for tuples, and a failed pre-build's `0 tests collected`; the construct index takes a row's purpose from its value declaration.
