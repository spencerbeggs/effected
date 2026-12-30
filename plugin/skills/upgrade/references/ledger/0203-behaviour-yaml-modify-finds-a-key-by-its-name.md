---
id: "0203"
title: "yaml: modify finds a key by the name Yaml.parse gives it"
kind: behaviour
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

- A segment of the path of `YamlFormat.modify` finds a key that is no string: `"90"` finds `90: 1`, `"31"` finds `0x1F: 1`, `"true"` finds `true: 1` and `""` finds an empty or a `null` key. Setting such a key added a second entry (`90: 1` and `'90': 2`), and removing it did nothing without an error.
- A number finds a string key of the same name too: `90` finds `"90": 1`. In a list, a segment is an index as before.
- Where two keys of a mapping have one name, the last one gets the value, as its value is the one that is read, and a removal takes every one of them. The first one was changed or removed before, or the one that is a string.
- The search finds the code that uses the package. Remove a workaround that passes such a key as a number or edits the text by hand.
