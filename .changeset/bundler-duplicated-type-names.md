---
"@effected/bundler": minor
---

## Breaking Changes

### `PortableTsconfig` and `ResolvedCompilerOptions` are no longer exported

`resolvePortableTsconfig` now returns the `PortableTsconfig` of `@effected/tsconfig-json`. Its fields are `readonly`, `$schema` is typed as the literal `"https://json.schemastore.org/tsconfig"` rather than `string`, and `compilerOptions` is a `Record<string, unknown>`.

**Migration:** import the type from `@effected/tsconfig-json`, and add that package to your own manifest. Replace `ResolvedCompilerOptions` with `PortableTsconfig["compilerOptions"]`. Code that assigned to a field of the result must build a new object instead.

```typescript
import type { PortableTsconfig } from "@effected/tsconfig-json";

type CompilerOptions = PortableTsconfig["compilerOptions"];
```

### Two types have new names

| Before | After |
| :--- | :--- |
| `ResolvedTsconfig` | `DtsResolvedTsconfig` |
| `ExtractOptions` | `ExtractEntriesOptions` |

**Migration:** rename the type imports. No function changes its name or behaviour.
