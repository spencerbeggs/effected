---
id: "0049"
title: "github-references: the KeywordFamily type is IssueKeywordFamily, and IssueReferences.KeywordFamily once the package is @effected/github"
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

- The `KeywordFamily` type of `@effected/github-references`, the return type of `keywordFamily()`, is `IssueKeywordFamily` from 0.17.0 on. Rename the import and each annotation.
- An upgrade past entry 0264 moves to `@effected/github`. There, import `IssueReferences` and write `IssueReferences.KeywordFamily` for the type and `IssueReferences.keywordFamily` for the function. Skip `IssueKeywordFamily`, which `@effected/github` does not have.
- Nothing changes at run time.
- `KeywordFamily` from `@effected/schemastore` or `@effected/plugin` is a different type and keeps its name.
- The pattern finds single-line imports. Read every multi-line import from `@effected/github-references`.
