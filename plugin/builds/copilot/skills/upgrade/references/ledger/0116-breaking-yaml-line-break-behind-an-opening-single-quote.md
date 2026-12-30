---
id: "0116"
title: "yaml: a single-quoted string that goes to the next line right behind its opening quote starts with a space, which was dropped"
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

- A line break inside a quoted string is one space. Directly behind an opening `'` it was dropped: `'` with `x'` on the next line read as `"x"` and is `" x"` now. A string in double quotes had the space already.
- With a blank line behind the quote the value starts with a line break, as before.
- Every entry point of `@effected/yaml` that reads YAML is covered, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find the strings, run `git grep -nE "(^|[[:space:],[{:])'[[:space:]]*$" -- '*.yml' '*.yaml'`. Put the first word behind the quote where the space is not wanted.
