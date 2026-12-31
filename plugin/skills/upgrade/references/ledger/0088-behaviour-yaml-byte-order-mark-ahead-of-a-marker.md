---
id: "0088"
title: "yaml: a byte order mark ahead of a document marker belongs to the document it opens, where it was read as an empty document of its own"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown-lint|markdown/MarkdownlintConfigFile|pnpm|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- A text that starts with a byte order mark (U+FEFF) and then `---`, a comment and `---`, or a `%YAML` directive, had an extra empty document in front. `Yaml.parse` gave `null` for the file, `Yaml.parseAll` gave `[null, ...]`, and `YamlFormat.format` wrote that `null` into it. A directive after the mark was refused with `InvalidDirective`. The mark is part of the document it opens now, and the file reads as the same text without it.
- `YamlDocument.parse` and `parseAll`, the string codecs and `YamlFormat.modify` change in the same way. So do the kit packages that read a file through `@effected/yaml`: `YamlCodec` of `@effected/config-file`, `PnpmWorkspaceFile` and `PnpmSettings` of `@effected/pnpm`, the `pnpm-workspace.yaml` readers of `@effected/workspaces`, `ActionManifest` of `@effected/github-actions`, `MarkdownlintConfigFile`, which was in `@effected/markdown-lint` and is in `@effected/markdown` now (entry 0238), the ledger of `@effected/changesets`, and the `action.yml` validation of `@effected/bundler`, which `effected action build` runs. They took such a file for an empty one.
- Remove code that skips the extra first item of `parseAll`, or that strips the mark before a parse.
- The search finds the code that reads YAML. To list the files that start with the mark, run `git grep -lP '^\x{FEFF}' -- '*.yml' '*.yaml'` where Git has PCRE support. In one that was formatted before, look for a first line that holds only the mark and `null`, and delete that `null`.
