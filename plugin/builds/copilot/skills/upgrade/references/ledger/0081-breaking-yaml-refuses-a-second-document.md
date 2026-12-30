---
id: "0081"
title: "yaml: a function that reads one document fails on a stream of several, where it returned the first and dropped the rest"
kind: breaking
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
detect: ["(^|[^A-Za-z0-9_])Yaml\\.(parse|parseResult|schema|bind|fromString|YamlFromString|schemaFromString|FromString|equals|equalsValue)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument\\.(parse|parseResult|schema|schemaFromString|FromString)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(YamlCodec|YamlFrontmatter)([^A-Za-z0-9_]|$)", "(from|import\\()[[:space:]]*[\"']@effected/(markdown-lint|pnpm|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `Yaml.parse`, `Yaml.parseResult`, `Yaml.bind`, `YamlDocument.parse`, `YamlDocument.parseResult` and the one-document string codecs of both modules (`FromString` and `schemaFromString`) returned the first document of a stream without a word about the others. They fail now with `YamlParseError` and a `MultiDocumentStream` diagnostic at the second document. The message names the functions that read a stream.
- `Yaml.equals` and `Yaml.equalsValue` compared the first documents only. They answer `false` for a stream of several, even against itself: compare the results of `Yaml.parseAllResult`.
- A document that ends in `---` has an empty second document, and is refused. One that starts with `---`, or ends in `...`, is one document and reads as before.
- For a text that may hold several documents (a Kubernetes manifest, a `pnpm-lock.yaml`), call `Yaml.parseAll`, `Yaml.parseAllResult`, `Yaml.schemaAllFromString(Schema.Unknown)`, `YamlDocument.parseAll` or `YamlDocument.parseAllResult`, and choose the document. Code that wanted the first alone takes `[0]` of that.
- `YamlFormat.format`, `YamlLint`, `YamlVisitor` and `YamlToken` take a stream as before, and `YamlFormat.modify` refuses one as before.
- Packages that read one document through `@effected/yaml` refuse a stream too, each with its own error: `YamlCodec` of `@effected/config-file`, `YamlFrontmatter` of `@effected/markdown`, `PnpmWorkspaceFile` and `PnpmSettings` of `@effected/pnpm`, the `pnpm-workspace.yaml` readers of `@effected/workspaces`, `ActionManifest` of `@effected/github-actions`, the YAML config of `@effected/markdown-lint`, the ledger and the `ChangesetFile` front matter of `@effected/changesets`, and the `action.yml` validation of `@effected/bundler`, which `effected action build` runs. The lockfile readers read the whole stream and do not change.
- The search finds the calls by name and each import of those packages. It does not find a call through a `Yaml` or `YamlDocument` imported under another name, nor a command such as `effected action build`.
- `MultiDocumentStream` is a new member of `YamlDiagnostic.ComposerErrorCode`, and `YamlDiagnostic.isFatal` answers `true` for it. It was in `YamlDiagnostic.ModifyErrorCode` and `YamlDiagnostic.ErrorCode` already.
- To find a file that stops loading, run `git grep -cE '^---([[:space:]]|$)' -- '*.yml' '*.yaml'` and look at each count above 1.
