---
id: "0039"
title: "bundler: ConfigValidationError is BuildConfigError, tag and issues.json name included"
kind: breaking
shows: typed
applies:
  "@effected/bundler": ">=0.16.0"
  "@effected/engine": ">=0.30.0"
  "@effected/plugin": ">=0.20.0"
detect: ["import (type )?\\{[^}]*ConfigValidationError[^}]*\\} from \"@effected/bundler\"", "BundlerError.*ConfigValidationError", "ConfigValidationError.*BundlerError", "\"?name\"?: ?\"ConfigValidationError\"", "catchTag\\(\"ConfigValidationError\"", "ConfigValidationError"]
exclude: ["*.md"]
closes: ["#1822"]
changesets: ["bundler-build-config-error-rename", "engine-line-diff-and-build-error-rename"]
---

- `@effected/bundler` renames its `ConfigValidationError` to `BuildConfigError`. The `_tag` and the error's `name` change with it. Rename the import, and change a `catchTag("ConfigValidationError")`, a `_tag` comparison or a `catchTags` key to `"BuildConfigError"` wherever the error comes from `Bundler.build` or from `@effected/engine`'s `BuildRun.run`.
- `@effected/config-file` still ships its own `ConfigValidationError` with that tag. Before you change a tag string, check which package the failing effect comes from: a config load keeps the old tag, a build takes the new one. A handler that names only the old tag no longer catches a build's config failure, and the compiler reports that only where the error type is checked.
- `dist/prod/issues.json` records `failure.name` as `"BuildConfigError"`. Update a script or CI step that matches the old name there. Lines already written to `.cache/effected/*.jsonl` keep the old name.
- The message text and `effected package build`'s exit code are unchanged.
- A consumer that builds through the carrier `@effected/plugin` has no `@effected/bundler` in its lockfile, and its `issues.json` records the new name all the same.
