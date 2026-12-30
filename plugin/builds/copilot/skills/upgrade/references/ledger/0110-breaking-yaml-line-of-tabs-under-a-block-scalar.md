---
id: "0110"
title: "yaml: a line of tabs that stands left of the body of a block scalar is refused, where it was dropped"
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

- A line of only tabs under `|` or `>`, short of the column of the body, is no blank line: tabs do not indent. Under a header with a digit (`a: |2`, then a line with one tab) it was read as an empty body, and under a body as a blank line after it. Where a further entry follows, both fail now with a `YamlParseError` whose diagnostic is `UnexpectedToken` at the tabs.
- Behind the last value of a document the line is read as before: only blank lines and comments come after it, up to a `---`, a `...` or the end of the text.
- A line of spaces there is a blank line, as before, and tabs at the column of the body or past it are text.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it fails with its own error: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find a file that can fail now, run `git grep -nE "^ *$(printf '\t')[[:space:]]*$" -- '*.yml' '*.yaml'` and look for a `|` or `>` above each hit and an entry below it. Remove the tabs from the line.
