---
"@effected/ai-plugins": minor
---

## Features

### Skill routers

The plugin's 34 skills are restructured into six routers: `effect`, `effect-testing`, `effect-cli-and-mcp`, `effected-packages`, `actions` and `effected-tool`. The `upgrade` and `bootstrapping-an-action` skills stay as user-only skills. Agent preloads are now routers only.

* The session briefing no longer lists skills
* `building-a-format-package` moves to the repository's own skills
* The construct index is regenerated for `git`, `files` and `toml`

### Upgrade ledger

* New upgrade-ledger entries 0073 to 0086 cover this release's `git`, `files`, `toml`, `kit`, `cli-kit`, `config-file` and `pnpm-plugin-effected` changes: the four `git` breaks (two new `GitShape` members, the new `operation` states, cone normalisation, `sameLocal` without `home` and empty `configGetAll` values), the `AtomicFile.update` step error and lock-path conflict, the `toml` lone-surrogate parse refusal, the `ErrorText` rendering change, the `ConfigValidationError.origins` pairing fix, the catalog plugin's kit-scoped Effect overrides with the release-candidate pairings removed, the fold of `effected:build` into `effected`, and adopt entries for `operationInProgress`, `ignoreSubmodules`, `remoteUrl` `asWritten`, `Gitmodules.resolveUrl` with `submoduleUrlBase`, `GitRemote.resolveLocalPath` and the `insertTable` `comments` option
