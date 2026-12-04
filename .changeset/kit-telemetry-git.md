---
"@effected/git": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.git` prefix

Every span this package emits is renamed from `Module.operation` to `effected.git.Module.operation`: `Git.show` is now `effected.git.Git.show`. Every span attribute moves to an `effected.git.<snake_case>` key, and several generic names became specific ones:

* `name` is `branch_name`, `remote_name` or `tag_name`, by operation; `path` is `submodule_path`, `worktree_path` or `path`
* `a`/`b` (and `left`/`right`) are `left_ref`/`right_ref`; `source` is `source_ref` or `source_path`; `index` is `stash_index` or `update_index`; `directory` is `clone_directory` or `directories`
* Lists are recorded as counts: `path_count`, `pattern_count`, `refspec_count`, `include_count`, `exclude_count`
* A submodule's `branch` is `effected.git.submodule_branch`
* The `remote` attribute on the default-branch and remote-URL spans is dropped, since a remote argument may be a URL with credentials

The command transcript's log annotations `git.cwd`, `git.exitCode` and `git.durationMs` are now `effected.git.cwd`, `effected.git.exit_code` and `effected.git.duration_ms`.

**Migration:** dashboards, alerts, sampling rules, tests and log queries that match a span name or read an attribute or annotation by key must use the new names. The plugin's span index lists every key.

## Features

* New metrics `effected.git.spawn.count` (git processes that ended, tagged `exit_class`) and `effected.git.spawn.duration` (seconds from spawn to end)
