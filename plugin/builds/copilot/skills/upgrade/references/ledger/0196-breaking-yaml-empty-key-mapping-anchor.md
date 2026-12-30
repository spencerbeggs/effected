---
id: "0196"
title: "yaml: an anchor above a mapping whose first key is empty is the anchor of the mapping"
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

- With `- &x` above an indented `: *x`, the anchor names the mapping and not its empty key, as it does above `a: *x`. The alias stands inside what it names. YAML allows such a cycle; `Yaml.parse` and `YamlDocument.parse` refuse it by a rule of this package, with `UndefinedAlias`, as they do for `a: *x`. They read the text as `[{ "": null }]`.
- With a value other than such an alias the text reads as before, and the anchor is on the `YamlMap` in the nodes. A later `*x` stands for the mapping, where it stood for `null`.
- The search finds the code that reads YAML. To name the empty key alone, write the anchor on its line: `- &x : 1`.
