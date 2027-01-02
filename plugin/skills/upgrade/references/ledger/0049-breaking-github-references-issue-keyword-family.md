---
id: "0049"
title: "github-references: the KeywordFamily type is IssueKeywordFamily"
kind: breaking
shows: typed
applies:
  "@effected/github-references": ">=0.17.0"
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z])KeywordFamily([^A-Za-z].*)?from [\"']@effected/github-references[\"']"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["github-references-keyword-family-rename"]
---

- The `KeywordFamily` type of `@effected/github-references`, the return type of `keywordFamily()`, is `IssueKeywordFamily`. An upgrade past entry 0264 imports it from `@effected/github`, which never had the old name. Rename the import and each annotation. The `keywordFamily` function keeps its name, and nothing changes at run time.
- `KeywordFamily` from `@effected/schemastore` or `@effected/plugin` is a different type and keeps its name.
- The pattern finds single-line imports. Read every multi-line import from `@effected/github-references`.
