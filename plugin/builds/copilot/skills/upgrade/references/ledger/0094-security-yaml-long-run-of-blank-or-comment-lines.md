---
id: "0094"
title: "yaml: a run of more than about 120,000 blank or comment lines is read, where it threw a RangeError past the typed errors"
kind: security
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

Take the release. A YAML text of about 120 KB, `a: 1` and empty lines, made every reader of `@effected/yaml` throw `RangeError: Maximum call stack size exceeded`: a `Result` function threw instead of returning, and an Effect died with a defect that `catchTag` does not see. Whoever could hand a program a YAML file could end it.

- `Yaml.parse`, `YamlDocument.parse`, their `Result` and all-document forms, `YamlFormat`, `YamlLint` and `YamlVisitor` read such a text now, to the value it has with one blank line. There is no limit on the lines.
- The readers built on them are fixed with them: `ActionManifest` of `@effected/github-actions`, `ChangesetFile` of `@effected/changesets`, `YamlCodec` of `@effected/config-file`, `YamlFrontmatter` of `@effected/markdown`, `PnpmWorkspaceFile` of `@effected/pnpm` and the rest.
- The search finds the code that reads YAML. Remove a `try` or a `catchCause` that is there for this `RangeError`.
- Keep a size limit you put on untrusted text: the time and the memory to read it still grow with its length.
