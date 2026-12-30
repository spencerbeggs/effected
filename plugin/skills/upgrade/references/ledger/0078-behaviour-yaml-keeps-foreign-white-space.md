---
id: "0078"
title: "yaml: a plain value keeps a no-break space, U+2028, U+3000, a byte order mark and other Unicode spaces at its ends, where they were dropped"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- YAML's white space is the space and the tab. `@effected/yaml` also dropped U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 and U+FEFF from the ends of an unquoted key or value. It keeps them now, so a document that holds one reads as a different string: `port: 80` with a no-break space before `80` is the string, not the number. Quoted strings read as before.
- A byte order mark is still skipped where a document starts. Anywhere else it is part of the key or value it stands in. A file with a mark on a line of its own after content stops loading, as YAML requires: delete the mark.
- In a directive line such a character is part of the parameter: `YamlDocument.directives` held two parameters for one with a no-break space inside. The lint rules `document-start` and `document-end` count a text of such characters alone as a document.
- `Yaml.stringify` writes such a string so that it reads back as itself, and quotes one that begins with a byte order mark. A string with a line break inside a flow collection is written double-quoted, where a block scalar was written that read back as other text. With a positive `lineWidth`, a line is never folded before a character YAML reads as syntax.
- The same holds for what other kit packages read through `@effected/yaml`: `PnpmWorkspaceFile` and `PnpmSettings` of `@effected/pnpm`, the `pnpm-workspace.yaml` readers of `@effected/workspaces`, `ActionManifest` of `@effected/github-actions`, the YAML config of `@effected/markdown-lint`, the ledger and the `ChangesetFile` front matter of `@effected/changesets`, and the `action.yml` validation of `@effected/bundler`, which `effected action build` runs.
- The search finds the code that reads or writes YAML, `YamlCodec` and `YamlFrontmatter` included. To find a file whose values change, run `git grep -nP '[\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]' -- '*.yml' '*.yaml'`, where Git has PCRE support. Ignore a mark that opens the file and a hit inside quotes, a comment or the middle of a value.
- Such a character is usually pasted by accident: replace it with a space. Remove a workaround that trims or escapes these characters around a parse or a write.
