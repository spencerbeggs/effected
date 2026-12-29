---
id: "0081"
title: "yaml: a function that reads one document fails on a stream of several, where it returned the first and dropped the rest"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])Yaml\\.(parse|parseResult|schema|bind|fromString|YamlFromString|equals|equalsValue)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument\\.(parse|parseResult|schema)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(YamlCodec|YamlFrontmatter|PnpmWorkspaceFile)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `Yaml.parse`, `Yaml.parseResult`, `Yaml.schema`, `Yaml.bind`, `Yaml.fromString`, `Yaml.YamlFromString`, `YamlDocument.parse`, `YamlDocument.parseResult` and `YamlDocument.schema` returned the first document of a stream without a word about the others. They fail now with `YamlParseError` and a `MultiDocumentStream` diagnostic at the second document. The message names the functions that read a stream.
- `Yaml.equals` and `Yaml.equalsValue` compared the first documents only. They answer `false` for a stream of several, even against itself: compare the results of `Yaml.parseAllResult`.
- A document that ends in `---` has an empty second document, and is refused. One that starts with `---`, or ends in `...`, is one document and reads as before.
- A byte order mark ahead of `---` was read as an empty first document, so such a file gave `null` from `Yaml.parse` and `[null, ...]` from `Yaml.parseAll`, and `YamlFormat.format` wrote that `null` into it. It is one document now. Drop code that skips the extra first item.
- For a text that may hold several documents (a Kubernetes manifest, a `pnpm-lock.yaml`), call `Yaml.parseAll`, `Yaml.parseAllResult`, `Yaml.allFromString`, `YamlDocument.parseAll` or `YamlDocument.parseAllResult`, and choose the document. Code that wanted the first alone takes `[0]` of that.
- `YamlFormat.format`, `YamlLint`, `YamlVisitor` and `YamlTokens` take a stream as before, and `YamlFormat.modify` refuses one as before.
- Packages that read one document through `@effected/yaml` refuse a stream too, each with its own error: `YamlCodec` of `@effected/config-file`, `PnpmWorkspaceFile` and `PnpmSettings` of `@effected/pnpm`, the `pnpm-workspace.yaml` readers of `@effected/workspaces`, `ActionManifest` of `@effected/github-actions`, the YAML config of `@effected/markdown-lint` and the ledger of `@effected/changesets`. The lockfile readers read the whole stream and do not change. The search does not find a call into those packages except by `PnpmWorkspaceFile`.
- `MultiDocumentStream` is a new member of `YamlComposerErrorCode`, and `YamlDiagnostic.isFatal` answers `true` for it. It was in `YamlModifyErrorCode` and `YamlErrorCode` already.
- To find a file that stops loading, run `git grep -cE '^---([[:space:]]|$)' -- '*.yml' '*.yaml'` and look at each count above 1.
