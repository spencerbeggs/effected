---
id: "0143"
title: "cli-kit: CliFormat JSON output can escape invisible and reordering characters"
kind: adopt
shows: none
applies:
  "@effected/cli-kit": ">=0.43.0"
detect: ["CliFormat\\.print(Json)?\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["cli-kit-json-escape-invisible"]
closes: [1779]
---

- **Where the JSON you print holds text your program did not write** (a path, a title, a config value), pass `escape: "invisible"` to `CliFormat.printJson` or `CliFormat.print`. Bidi controls, zero-width characters and the like come out as `\uXXXX`, and a parser reads back the identical data.
- **Where you replace such characters in the data or the serialized text yourself**, drop that code. Removing them changes the data, and the option does not.

Check each shape against the installed `.d.ts`.
