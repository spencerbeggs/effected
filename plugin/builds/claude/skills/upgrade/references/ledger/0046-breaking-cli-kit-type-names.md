---
id: "0046"
title: "cli-kit: four option types are renamed, and the duration types come from kit"
kind: breaking
shows: typed
applies:
  "@effected/cli-kit": ">=0.45.0"
detect: ["(^|[^A-Za-z0-9_$])(AnnotationLevel|MainOptions|DurationWordsOptions|DurationWordsUnit)[^A-Za-z0-9_$].*from [\"']@effected/cli-kit[\"']", "(^|[^A-Za-z0-9_$])RunOptions[^A-Za-z0-9_$].*from [\"']@effected/cli-kit/testing[\"']"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["cli-kit-duplicated-type-names"]
---

- `@effected/cli-kit` renames three types. `AnnotationLevel` is `GithubAnnotationLevel`, `MainOptions` is `CliMainOptions`, and `RunOptions` from `@effected/cli-kit/testing` is `CliTestRunOptions`. Rename each import and use. The shapes are unchanged.
- `DurationWordsOptions` and `DurationWordsUnit` are no longer exported from `@effected/cli-kit`. Import them from `@effected/kit`. Add `@effected/kit` to the consumer's own dependencies if it is not there: it is a regular dependency of `@effected/cli-kit`, so the consumer cannot import it without declaring it.
- `AnnotationLevel` from `@effected/github`, `RunOptions` from `@effected/commands`, and `MainOptions` from `@effected/cli/main` or `@effected/mcp/main` keep their names.
- The patterns find single-line imports. Read every multi-line import from `@effected/cli-kit` and `@effected/cli-kit/testing`.
