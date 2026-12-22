---
id: "0142"
title: "toml: describe({ content: false }) reports a TOML failure without quoting the file"
kind: adopt
shows: none
applies:
  "@effected/toml": ">=0.25.0"
  "@effected/markdown": ">=0.44.0"
  "@effected/changesets": ">=0.25.0"
detect: ["TomlParseError", "TomlModificationError", "TomlStringifyError", "TomlDiagnostic"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["toml-describe-without-content", "breaking-floor-effected-markdown", "breaking-floor-effected-changesets"]
closes: [1778]
---

- **Where you print or log a TOML error's `message` for a file the program's user did not write, or one that may hold secrets**, print `error.describe({ content: false })`. It gives the code and position only. `message` quotes values and keys of the file.
- **Where you decode such a file through `Toml.schema`, `Toml.bind` or `Toml.TomlFromString`**, call `Toml.parse` first and decode its result. The schema forms fold the quoting message into their `SchemaError`.

`@effected/markdown` peers on `@effected/toml`, and `@effected/changesets` on `@effected/markdown`: move them in the same install.

Check each shape against the installed `.d.ts`.
