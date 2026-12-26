---
"@effected/commands": minor
---

## Breaking Changes

### `ModuleResolution` is now `ModuleResolver`

The class exported from `@effected/commands/node-sync` is renamed, with no alias for the old name. Its methods are unchanged. The span `effected.commands.ModuleResolution.loadOptional` is now `effected.commands.ModuleResolver.loadOptional`.

**Migration:** rename the import and its uses, and update any dashboard or alert that selects the old span name.

```ts
import { ModuleResolver } from "@effected/commands/node-sync";
```

## Documentation

- The documentation for a detached pipeline's error now states that it names the pipeline's programs and none of their arguments
