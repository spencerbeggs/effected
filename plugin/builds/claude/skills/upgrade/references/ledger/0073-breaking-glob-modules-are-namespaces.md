---
id: "0073"
title: "glob: one namespace per module, the pattern class is GlobPattern.GlobPattern and the set class is GlobSet.GlobSet"
kind: breaking
shows: typed
applies:
  "@effected/glob": ">=0.29.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(GlobPatternError|GlobPatternOptions|EnumerationRoot|WildcardOptions)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\"']@effected/glob[\"']", "^[[:space:]]*(type[[:space:]]+)?(GlobPatternError|GlobPatternOptions|EnumerationRoot|WildcardOptions)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/glob[\"'].*)?$", "(^|[^A-Za-z0-9_])GlobPattern[.]alternativeCount([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/glob` now exports three namespaces in place of a flat list: `GlobPattern`, `GlobSet` and `Wildcard`. Each is also a subpath, such as `import * as GlobPattern from "@effected/glob/GlobPattern"`. The root exports the same three names. Check them against the installed `.d.ts`.
- These calls keep their spelling: `GlobPattern.compile`, `.compileResult`, `.escape`, `.unescape` and `.FromString`, `GlobSet.compile` and `.compileResult`, and `Wildcard.compile` and `.matches`. So do the methods and getters of a compiled pattern or set, such as `pattern.matches(path)`.
- `GlobPattern.alternativeCount` is `GlobPattern.alternativeCountResult`. It takes the same arguments and returns the same `Result`.
- `GlobPattern` and `GlobSet` are namespaces now, each with a class of its own name. Write both parts wherever the class itself is meant: a type (`pattern: GlobPattern.GlobPattern`), an `instanceof` and a schema (`Schema.Struct({ include: GlobPattern.GlobPattern })`, `Schema.decodeUnknownEffect(GlobSet.GlobSet)`). No pattern can find these uses, because the import keeps its spelling. The typecheck reports each one.
- The members every `Schema.Class` supplies stay on the class: `GlobPattern.GlobPattern.make({ source })`, `GlobSet.GlobSet.make({ patterns })`, `GlobPattern.GlobPattern.fields`. No pattern finds the old `GlobPattern.make(...)`; the typecheck reports it.
- No pattern finds a flat name read through a namespace import of the root or a dynamic `import("@effected/glob")`. After `import * as Glob from "@effected/glob"`, the old `Glob.GlobPatternOptions` is `Glob.GlobPattern.GlobPatternOptions`, and `Glob.GlobPattern.make(...)` is `Glob.GlobPattern.GlobPattern.make(...)`. Nor does one find a line of an import of several lines that holds several names, such as `GlobPatternError, GlobPatternOptions,` or `GlobSet, WildcardOptions } from "@effected/glob";`. The typecheck reports them all.
- `GlobSet` raises the same error as `GlobPattern`, and that error is `GlobPattern.GlobPatternError`. Its fields, message and `_tag` are unchanged, so `Effect.catchTag("GlobPatternError", ...)` stays as it is.
- Matching does not change: the same patterns match the same paths, and every limit is the same.
- Where another entry names one of the old types or errors, write the new name.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `GlobPattern` (the class) | `GlobPattern.GlobPattern` |
| `GlobPattern.alternativeCount` | `GlobPattern.alternativeCountResult` |
| `GlobPatternOptions` | `GlobPattern.GlobPatternOptions` |
| `GlobPatternError` | `GlobPattern.GlobPatternError` |
| `EnumerationRoot` | `GlobPattern.EnumerationRoot` |
| `GlobSet` (the class) | `GlobSet.GlobSet` |
| `WildcardOptions` | `Wildcard.WildcardOptions` |
