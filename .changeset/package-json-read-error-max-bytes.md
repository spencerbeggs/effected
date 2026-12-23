---
"@effected/package-json": minor
---

## Features

- `PackageJsonReadError` has an optional `maxBytes`, set only when `PackageJsonFile.readField` refuses a file larger than that bound. The message names the bound too
