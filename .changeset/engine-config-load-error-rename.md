---
"@effected/engine": minor
---

## Breaking Changes

### `ConfigLoadError` is now `SchemastoreConfigLoadError`

The error class exported from `@effected/engine/schema` has a new name, and its `_tag` and Schema identifier change with it. Its `path`, `reason` and message are unchanged.

**Migration:** rename the import, and change every match on the old tag.

```typescript
import { SchemastoreConfigLoadError } from "@effected/engine/schema";
import { Effect } from "effect";

program.pipe(
  Effect.catchTag("SchemastoreConfigLoadError", (error: SchemastoreConfigLoadError) => Effect.logError(error.message)),
);
```

### `RunOptions` is now `RunnerOptions`

The options interface of `Runner.run`, exported from `@effected/engine/schema`, has a new name. Its fields are unchanged.

**Migration:** rename the type import.
