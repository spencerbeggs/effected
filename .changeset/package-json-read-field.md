---
"@effected/package-json": minor
---

## Features

- `PackageJsonFile.readField(path, ["okfit", "profile"], schema, options)` reads one field of a `package.json` nobody has vetted. It reads at most `maxBytes` (1 MiB by default), stays inside `confineTo` when that is given, and decodes only that field. An absent field is `Option.none()`, and no failure quotes the file's text
