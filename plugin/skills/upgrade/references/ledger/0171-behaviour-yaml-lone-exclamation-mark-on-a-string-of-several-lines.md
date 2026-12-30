---
id: "0171"
title: "yaml: a string of several lines behind a lone exclamation mark is written so that it reads back"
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

- `YamlFormat.format` and `YamlDocument.stringify` write a string of several lines with the tag `!` like one with any other tag: `a: ! |` on the line of the key and in a list alike, with the text one step in. The text stood one step deeper, and under a key the `!` had a line of its own.
- Where the string starts with a space or a line break the header names its indentation, `|2-`, and the step too many became a part of the string: `- ! |2` with a text of one space and `p` was written as one of three spaces and `p`, with no error.
- The search finds the code that uses the package. Update a snapshot that holds such a string. Where a file was formatted before, look for a `! |` or a `! >` with a digit behind it, and compare its text with an older version of the file.
