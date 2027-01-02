---
id: "0261"
title: "schemastore: SchemaVersioning.fileName and schemaUrl take appendVersion in an options object, not as a positional boolean"
kind: breaking
shows: typed
applies:
  "@effected/schemastore": ">=0.40.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(^|[^A-Za-z0-9_])(fileName|schemaUrl)[(].*,[[:space:]]*(true|false)[[:space:]]*[)]", "(^|[^A-Za-z0-9_])(fileName|schemaUrl)[(].*,[[:space:]]*([A-Za-z0-9_$]+[.])*[A-Za-z0-9_$]*[aA]ppendVersion[[:space:]]*[)]"]
exclude: ["*.md"]
---

- The last argument of both functions was a boolean. Write `SchemaVersioning.fileName(name, version, "versioned", { appendVersion: false })` and `SchemaVersioning.schemaUrl(baseUrl, name, version, "versioned", { appendVersion: false })`.
- `name`, `baseUrl`, `version` and `layout` stay positional, and the default is still `appendVersion: true`. A call that passed no boolean needs no change.
- The type of the new argument is `SchemaVersioning.FileNameOptions` in `@effected/schemastore`. `@effected/plugin` gives it no name.
- `appendVersion` in `HostedSchema.github`, `HostedSchema.custom`, `SchemaVersioning.catalogUrls` and a `schemastore.config.ts` was already a named option and does not change.
- **In JavaScript nothing fails.** A boolean has no `appendVersion` property, so an unchanged `false` now reads as the default and the file name keeps its `-<version>` suffix. Search the JavaScript by hand.
- No pattern finds a call that spans several lines, one that passes the boolean under another name, or one through a destructured or stored reference to the function. The typecheck reports each one in TypeScript.
- Two entry points hold `SchemaVersioning`: `@effected/schemastore` and `@effected/plugin`. Both changed.
