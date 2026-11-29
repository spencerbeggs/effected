---
"@effected/lsp": minor
---

## Features

- `LspEdit.replacement` builds the one minimal `TextEdit` that turns one version of a document into another, or `Option.none()` when they are identical. It supports the `utf-8`, `utf-16` and `utf-32` position encodings and never splits a surrogate pair or a `\r\n`.
- `LspEdit.workspace` wraps edits in a versioned `WorkspaceEdit` for one document.
- `LspPositionIndex` is a prebuilt index converting between UTF-16 offsets and LSP positions in the negotiated encoding, with `O(log n)` lookups. Out-of-range input clamps as the LSP specification describes; a non-integer throws a `RangeError`.

```ts
import { LspEdit } from "@effected/lsp";
import { Option } from "effect";

const edit = LspEdit.replacement(before, after, { encoding: "utf-8" });
const change = LspEdit.workspace(uri, version, Option.toArray(edit));
```
