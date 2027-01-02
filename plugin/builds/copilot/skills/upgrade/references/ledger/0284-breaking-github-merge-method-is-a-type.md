---
id: "0284"
title: "github: MergeMethod is a type as well as a schema, so a local type of that name conflicts with the import"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])type[[:space:]]+MergeMethod[[:space:]]*=", "(^|[^A-Za-z0-9_])(interface|enum|class)[[:space:]]+MergeMethod([^A-Za-z0-9_]|$)"]
---

- Delete a local `type MergeMethod = typeof MergeMethod.Type` in a file that imports `MergeMethod` from `@effected/github`. The import brings the type too, so the file fails to compile with TS2440, "Import declaration conflicts with local declaration". The type is the same: `"merge" | "squash" | "rebase"`.
- If the file exported the alias, export the import in its place: `export { MergeMethod }`, or `export type { MergeMethod }` for the type alone.
- A local type of that name that means something else needs another name, or the import does: `import { MergeMethod as MergeMethodSchema } from "@effected/github"`.
- A file that declares the name and does not import it from `@effected/github` still compiles. Skip it, or use the package's type.
- `typeof MergeMethod.Type` written in place still compiles. `MergeMethod` is shorter.
