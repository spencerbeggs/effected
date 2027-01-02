---
id: "0264"
title: "github-references: the package is gone, and @effected/github has the whole issue-reference grammar in its IssueReferences namespace"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
  "@effected/pnpm-plugin-effected": ">=0.33.3"
detect: ["@effected/github-references"]
exclude: ["*.md"]
renames:
  "@effected/github-references": "@effected/github"
---

- `@effected/github-references` has no new version and no shim, and the `effected` catalog no longer lists it. A manifest that asks for it as `catalog:effected` or `catalog:effected:peers` fails at install.
- In every `package.json`, replace `@effected/github-references` with `@effected/github`, or remove it where `@effected/github` is already listed.
- Replace the import with `import { IssueReferences } from "@effected/github"`, and read each name from the namespace. Six have a new name there:

| Old | New |
| --- | --- |
| `harvestIssueReferences` | `IssueReferences.harvest` |
| `harvestReferenceLists` | `IssueReferences.harvestLists` |
| `parseBareLineReference` | `IssueReferences.parseBareLine` |
| `CLOSING_KEYWORDS`, `REFERENCE_KEYWORDS` | `IssueReferences.closingKeywords`, `IssueReferences.referenceKeywords` |
| the type `IssueKeywordFamily` | `IssueReferences.KeywordFamily` |

- The others keep their name, as in `IssueReferences.parseBareLines`:

| Kind | Names |
| --- | --- |
| Functions | `parseBareLines`, `keywordFamily` |
| List functions | `parseClosingList`, `parseClosingLists`, `parseReferenceList`, `parseReferenceLists`, `collectReferenceLists` |
| Types | `BareLineReference`, `ClosingKeyword`, `ClosingList`, `HarvestedReferenceList`, `IssueReference`, `ReferenceKeyword`, `ReferenceList` |

- `CLOSING_KEYWORDS`, `harvestIssueReferences`, `parseBareLineReference`, `ClosingKeyword`, `IssueReference` and `BareLineReference` were exports of the root of `@effected/github` before. Code that imports those six from it takes the same new spellings (entry 0295).
- No other `@effected` package exports the grammar, so the specifier is the one place the old package is held.
- The arguments and the results are unchanged. Every function is still pure and needs no client, layer or token.
- A package that used the grammar alone now installs the dependencies of `@effected/github`. Its bundle holds none of them, because the grammar imports nothing but `effect`.
- The search matches a string too: a list of externals, a `vi.mock` and a dependency allow list are not typechecked, so read those hits. Read a specifier built from parts, such as `` `@effected/${name}` ``, by hand: the search cannot find it.
