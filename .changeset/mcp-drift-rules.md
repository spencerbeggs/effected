---
"@effected/mcp": minor
---

## Breaking Changes

### `drift` takes a preset

The `drift` parameter of `schema_check` and `schema_build` is now `"open" | "semantic" | "strict"`, which replaces `"strict" | "semantic" | "allow"`. `force` means `drift: "open"`. Each schema in the result carries `rules` and `action` in place of `published` and `policy`, and the report's `override` replaces `policy`.

## Features

### `allow` writes one kind of change

The new `allow` parameter, an array of `"annotations"` and `"contract"`, writes every change of the named kinds for one call, whatever the rules say.
