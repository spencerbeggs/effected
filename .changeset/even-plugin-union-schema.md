---
"@effected/plugin": patch
---

## Bug Fixes

### `effected schema validate` keeps `$schema` for a union document

The bundled `effected schema validate` and the `schema_validate` MCP tool no longer strip a payload's `$schema` when the document's root is a union (`anyOf` or `oneOf`) whose branches declare it, so a valid payload against such a document passes.
