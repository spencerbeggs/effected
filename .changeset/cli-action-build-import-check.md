---
"@effected/cli": patch
---

## Features

- `effected action build` shows an `import check` row after the entries, summing each entry's load check: how many load, how many do not, how many stopped at a missing external and how many were skipped, or `off` when the check was off for every entry.
- `--verbose` adds a `config` block (minify, source maps, the load check, strictness, externals and ignored modules) and a `files` block listing every file the build wrote.
- Whether validation ran is read from the build's answer, so `--format json` and the report agree.
