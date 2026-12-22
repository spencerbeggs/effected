---
"@effected/toml": minor
---

## Features

- `TomlParseError`, `TomlStringifyError`, `TomlModificationError` and `TomlDiagnostic` have a `describe` method. `error.describe({ content: false })` gives the code and position without quoting the file, so a failure in a file you did not choose can be reported safely
