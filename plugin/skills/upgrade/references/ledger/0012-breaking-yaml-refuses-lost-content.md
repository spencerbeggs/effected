---
id: "0012"
title: "yaml: a document that lost content is now a parse error"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.35.0"
detect: ["@effected/yaml", "Yaml\\.parse", "YamlDocument\\.parse"]
exclude: ["*.md"]
closes: ["#1585"]
changesets: ["yaml-explicit-key-compact", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-markdown", "breaking-floor-effected-xdg"]
---

Parse every YAML file the project owns or generates once with the new version, and fix any that now fails. Each was read wrongly before.

- A second root node fails. An indented `a: 1` followed by `b: 2` in the first column answered only the second mapping, so check indented fixtures and template strings first: a stray leading indent on the first line is the usual cause.
- A `?` or `-` later on another entry's line fails, as does an anchor or tag before a `?` on its line or after a mapping's last entry.
- A `?` key holding a mapping or a sequence now has the right structure. Update a snapshot that pinned the old one.
