---
id: "0027"
title: "Kit span attributes and log annotations move to effected.<package>.<snake_case> keys"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.24.0"
  "@effected/config-file": ">=0.37.0"
  "@effected/crypto": ">=0.9.0"
  "@effected/env": ">=0.15.0"
  "@effected/git": ">=0.41.0"
  "@effected/github": ">=0.37.0"
  "@effected/github-actions": ">=0.40.0"
  "@effected/images": ">=0.12.0"
  "@effected/jsonl": ">=0.22.0"
  "@effected/jwt": ">=0.13.0"
  "@effected/mcp-kit": ">=0.19.0"
  "@effected/npm": ">=0.37.0"
  "@effected/oidc": ">=0.7.0"
  "@effected/runtimes": ">=0.21.0"
  "@effected/s3": ">=0.4.0"
  "@effected/store": ">=0.27.0"
  "@effected/templates": ">=0.23.0"
  "@effected/webhooks": ">=0.8.0"
  "@effected/workspaces": ">=0.51.0"
detect:
  - "\"(workspace\\.(root|files\\.count|packages\\.count|catalogs|releaseAgeMinutes)|jwt\\.(issuer|jwks\\.(keys|dropped))|webhook\\.(preset|outcome|verified_by)|git\\.(cwd|exitCode|durationMs)|mcp\\.tool\\.(name|replayed)|runOnce\\.(key|outcome))\""
  - "span\\.attributes|attributes\\.get\\(|CurrentLogAnnotations"
exclude:
  - "**/dist/**"
changesets: ["kit-telemetry-commands", "kit-telemetry-config-file", "kit-telemetry-crypto", "kit-telemetry-env", "kit-telemetry-git", "kit-telemetry-github", "kit-telemetry-github-actions", "kit-telemetry-images", "kit-telemetry-jsonl", "kit-telemetry-jwt", "kit-telemetry-mcp-kit", "kit-telemetry-npm", "kit-telemetry-oidc", "kit-telemetry-runtimes", "kit-telemetry-s3", "kit-telemetry-store", "kit-telemetry-templates", "kit-telemetry-webhooks", "kit-telemetry-workspaces"]
---

Span attributes and log annotations these packages record move to `effected.<package>.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key (`file.path`, `http.response.status_code`, `error.type`) where one fits. Generic names became specific ones, and several values are now recorded as a count or a length instead of the value. The compiler sees none of this.

- **Rewrite every query, alert, dashboard panel and test that reads a kit attribute or annotation by key.** The plugin's span index under the `effected-packages` skill lists every key per package; read the old-to-new tables in each package's changelog for the renames that are not a plain prefix.
- **Keys that are not a plain prefix**, the ones a mechanical rewrite misses: `@effected/git`'s `name`, `path`, `a`/`b`, `source`, `index` and `directory` split by operation (`branch_name`, `left_ref`, `source_ref`, `stash_index` and so on), and lists became counts; `@effected/github`'s `number`, `id`, `name`, `status`, `method`, `prefix` and `document` became `pull_number` or `issue_number`, `check_run_id` or `release_id`, `check_name`, `check_status`, `merge_method`, `tag_prefix` and `graphql_document`; `@effected/commands`' `argc` and `tool` became `argument_count` and `tool_name`; `@effected/npm`'s `npmrc`, `credential`, `tarball`, `package` and `version` became `npmrc_path`, `credential_kind`, `tarball_path`, `package_name` and `package_version`; `@effected/templates`' `key` and `sections` became `section_key` and `section_count`.
- **Values no longer recorded**, so a panel built on them goes empty: `@effected/s3`'s object `key` and list `prefix` (now `key_length` and `prefix_length`), the cache `key` in `@effected/github-actions` (now `cache_key_length`), `@effected/config-file`'s `paths` list (now `path_count`), `@effected/workspaces`' absolute `workspace.root` (now `root_marker` on the lookup, dropped elsewhere), `@effected/git`'s `remote` on the default-branch and remote-URL spans, and a shell command's text in `@effected/commands` (now the marker `(shell)`).
- **Log annotations moved too**: `git.cwd`, `git.exitCode` and `git.durationMs` are `effected.git.cwd`, `exit_code` and `duration_ms`; `@effected/github`'s `operation` is `effected.github.operation`; `@effected/store`'s degraded-cache warning carries `error.type` and the cause as the record's own cause, not a rendered `cause` annotation.
- **Two values changed**: `@effected/webhooks` records the outcome `valid` where it recorded `verified`, and the issuer in `@effected/jwt` and `@effected/oidc` is recorded without userinfo, query or fragment, or as `(unparsable)`.

The first search finds the old dotted keys; the second finds code that reads attributes or annotations, where a bare old key (`name`, `path`, `key`) may hide. Read each hit.
