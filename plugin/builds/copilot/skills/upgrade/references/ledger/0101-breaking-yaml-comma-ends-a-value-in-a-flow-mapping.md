---
id: "0101"
title: "yaml: a comma ends an unquoted value in a flow mapping before a key with no value, where the key was read as part of the value"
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

- `{a: b , c}` is `{ a: "b", c: null }` now, and `{a, c}` is `{ a: null, c: null }`. The entry after the comma had to have no colon for the text to go wrong: it was joined to the value before it (`{ a: "b c" }`), with no error. `{a: b, c: d}` and a list `[a, c]` read as before.
- An explicit key with nothing after it (`?`, and then `: c` on the next line) below stray text took that text as its key. The text is refused with `UnexpectedToken` now.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, so a file formatted before may have lost the comma. Each kit package that reads through it is covered as well: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. No pattern finds every such mapping: look in the files that code reads for a `{` with an entry that has no colon. A value there that is a joined text is two entries now. Where the comma was meant as text, put quotes around the value.
