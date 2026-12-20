---
"@effected/ai-plugins": minor
---

## Features

### The `upgrade` skill shows what its ledger count was measured against

- `applicable.mjs` prints `ledger: N entries from <source>` for each ledger it read, then a `moved:` line and one `<package> <from> -> <to>` line for each Effect or kit package whose version differs between the two lockfiles. A count of 0 now says what it was counted against, and a run with nothing moved points at `--base`. `--json` gains `ledgers` and `moved`.
- `bump-config-deps.mjs` takes a repeatable `--only <name>`, which bumps the named config dependency, or the name the ledger renames it to, and leaves every other pin as it is. A name that matches no config dependency exits 1 and writes nothing, and a bare `--only` exits 64.
- The skill tells the agent to hold another vendor's config plugin with `--only` when the dry run shows it crossing a major, and to name the held pin in its report.

## Documentation

- The `actions` skill's build reference and capabilities page cover the bundler's `[action.validation.allow]` table, and its GitHub API page and the `github` reference cover `WorkflowDispatch.rerun`, `RerunOptions` and the new `WorkflowRunStatus` fields. The `cli` reference describes the table and says an allowed warning prints with its reason.
- The `effected-tool` workspace-wiring page says a change to the tool is dogfooded by linking `@effected/plugin`.
- The effect-testing memfs page says `interleave` hooks `FileSystem` methods, not handle methods.
- The `effected-tool` schema authoring page says a `Schema.isPattern` check reaches the published document as `pattern` only when its regex carries the `u` flag.
- The `actions` GitHub API page lists `WorkflowDispatch.list`.
