---
id: "0084"
title: "yaml: a document past the nesting limit of 256 reports one error and reading stops, where it reported one for each level more"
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

- A document that nests more than 256 collections was refused with a `NestingDepthExceeded` diagnostic among up to one more for each level: 99,737 for 100,000 opening brackets. It is refused with that diagnostic alone now, at the first level past the limit. What was found earlier in the same document is not reported beside it.
- A list in a list of 100,000 levels (`- - - ...`) threw a `RangeError` instead of failing. It fails with the same diagnostic now.
- Reading stops there. `Yaml.parseAll` and `YamlDocument.parseAll` report nothing about later documents, `YamlVisitor` sends one `Error` event and no contents for the document, and `YamlLint.lint` reports one `parse-validity` finding and what the text rules find. `YamlLint.fixResult` takes no fix when a later document of the stream is past the limit.
- The limit is the same, and so is every document within it.
- The error types are the same in every package that reads through `@effected/yaml`: `YamlCodec` of `@effected/config-file`, `YamlFrontmatter` of `@effected/markdown`, `PnpmWorkspaceFile` of `@effected/pnpm` and the others. The list of diagnostics each carries is shorter.
- The search finds the code that reads YAML. Look there for code that counts the diagnostics, cuts a long list short, or takes the first one and expects `MalformedFlowCollection`. Remove a catch for the `RangeError`.
