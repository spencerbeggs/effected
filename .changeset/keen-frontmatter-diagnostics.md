---
"@effected/markdown": minor
---

## Features

* `FrontmatterDecodeError.diagnostics` lists where a frontmatter block failed to parse, as `SourceDiagnostic` values in one shape for yaml, toml and json. Reading a position no longer needs an import of the format package or an `instanceof` check on `cause`. Offsets are relative to the capture's `value`, so add the node's `valueStart` for the offset in the file
