---
"@effected/cli-kit": minor
---

## Features

- `CliFormat.print` and `CliFormat.printJson` take `escape: "invisible"`, which writes bidi controls, zero-width and tag characters, the byte order mark and U+2028/U+2029 as `\uXXXX` in JSON keys and values. Any JSON parser reads back the identical data
