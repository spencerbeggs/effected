---
id: "0284"
title: "github: MergeMethod.MergeMethod is a type as well as a schema, so a local type made from the schema can go"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])type[[:space:]]+MergeMethod[[:space:]]*=", "(^|[^A-Za-z0-9_])(interface|enum|class)[[:space:]]+MergeMethod([^A-Za-z0-9_]|$)"]
---

- `MergeMethod` imported from `@effected/github` is a namespace. `MergeMethod.MergeMethod` is both the schema and the type `"merge" | "squash" | "rebase"`.
- Delete a local `type MergeMethod = typeof MergeMethod.Type`, and write `MergeMethod.MergeMethod` where it was used. Left as it is, the alias fails to compile with TS2339, because the namespace has no `Type`.
- To keep a short name, write `type MergeMethod = MergeMethod.MergeMethod`. A type of that name does not conflict with the namespace.
- It does conflict with the import by name from the subpath, `import { MergeMethod } from "@effected/github/MergeMethod"`, which brings the schema and the type: the file fails with TS2440, "Import declaration conflicts with local declaration". Delete the alias there.
- If the file exported the alias, export the type again: `export type MergeMethod = MergeMethod.MergeMethod`.
- A file that declares the name and does not import it from `@effected/github` still compiles. Skip it, or use the package's type.
