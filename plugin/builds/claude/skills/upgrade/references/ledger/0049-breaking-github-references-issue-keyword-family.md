---
id: "0049"
title: "github-references: the KeywordFamily type is IssueKeywordFamily"
kind: breaking
shows: typed
applies:
  "@effected/github-references": ">=0.17.0"
detect: ["(^|[^A-Za-z])KeywordFamily([^A-Za-z].*)?from [\"']@effected/github-references[\"']"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["github-references-keyword-family-rename"]
---

- `@effected/github-references` renames the `KeywordFamily` type, the return type of `keywordFamily()`, to `IssueKeywordFamily`. Rename the import and each annotation. The `keywordFamily` function keeps its name, and nothing changes at run time.
- `KeywordFamily` from `@effected/schemastore` or `@effected/plugin` is a different type and keeps its name.
- The pattern finds single-line imports. Read every multi-line import from `@effected/github-references`.
