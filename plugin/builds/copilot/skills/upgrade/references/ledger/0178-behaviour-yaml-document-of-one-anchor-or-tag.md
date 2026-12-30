---
id: "0178"
title: "yaml: a document that holds nothing but an anchor or a tag keeps the document behind it"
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

- `YamlFormat.format` and `YamlDocument.stringify` end the line of such a document. They left out the line break, so the next marker became its text: `--- &x` with `--- d` on the next line came back as the one line `--- &x --- d`, a single document with the text `--- d`, and `--- !!str` with `...` below it came back as the text `...`. The last such document of a text ended in a space with no line break.
- The search finds the code that uses the package. Data was lost, not only moved: in a file with several documents that was formatted before, look for a line that starts with `--- &` or `--- !` and holds a second `---` or a `...`, and put that marker back on a line of its own.
