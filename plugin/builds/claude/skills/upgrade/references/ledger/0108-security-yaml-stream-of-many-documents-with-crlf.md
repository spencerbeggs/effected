---
id: "0108"
title: "yaml: a stream of many documents with CRLF line breaks is read in time linear in its length, where the time grew with the square of it"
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

- The whole text was copied with its line breaks changed once for each document. 80,000 lines of `---` with CRLF line breaks, 400 KB, held `Yaml.parseAll` for about 20 seconds. The time is linear now, as it was with LF.
- `Yaml.parseAll`, `Yaml.parseAllResult`, `Yaml.schemaAllFromString`, `YamlDocument.parseAll` and its `Result` twin are covered, and the `pnpm-lock.yaml` readers of `@effected/pnpm`, `@effected/lockfiles` and `@effected/workspaces`, which read a stream.
- No code change is needed, and no text reads differently. Remove a size limit in front of the reader that was there for this shape alone.
