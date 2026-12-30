---
id: "0107"
title: "yaml: a tag with a named handle that no %TAG directive declares is refused in the first document too, where only later documents were checked"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/lockfiles": ">=0.40.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `!a!b c` names the handle `!a!`. Without a `%TAG !a! <prefix>` line above the document it fails now with a `YamlParseError` whose diagnostic is `UnresolvedTag`. The value was read as if the tag were not there. In the second and later documents of a stream it was refused already.
- `!name`, `!!name` and the verbatim form `!<name>` need no directive, as before.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it fails with its own error: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find a file that fails now, run `git grep -nE '(^|[[:space:],[{])![A-Za-z0-9_-]+!' -- '*.yml' '*.yaml'`. Declare the handle, or write the tag with one `!`.
