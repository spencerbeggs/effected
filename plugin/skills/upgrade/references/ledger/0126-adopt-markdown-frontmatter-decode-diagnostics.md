---
id: "0126"
title: "markdown: FrontmatterDecodeError.diagnostics lists the parse failures, so no instanceof check on cause is needed"
kind: adopt
shows: none
applies:
  "@effected/markdown": ">=0.42.0"
detect: ["FrontmatterDecodeError", "instanceof (YamlParseError|TomlParseError|JsoncParseError)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-frontmatter-diagnostics"]
closes: [1732]
---

`FrontmatterDecodeError` in `@effected/markdown` now has a `diagnostics` getter: the format engine's positioned failures, in one shape for yaml, toml and json. `cause` is unchanged, so nothing breaks if you keep reading it.

- **Where you narrow `error.cause` with `instanceof YamlParseError`** (or the toml or jsonc class) to reach a position, read `error.diagnostics` instead. If that check was the only use of the format package's class, drop the import.
- **Offsets are relative to the frontmatter block**, as they were on `cause`. Keep adding the node's `valueStart` for an offset in the file.

The search lists every mention of the error, so its hits are candidates: look for one that reads `cause`. Check the shape against the installed `.d.ts`.
