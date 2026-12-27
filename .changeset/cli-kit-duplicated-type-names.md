---
"@effected/cli-kit": minor
---

## Breaking Changes

### Three types have new names

Each old name was also exported by another kit package. There are no aliases for the old names, and no runtime export changes.

| Before | After | Entry point |
| :--- | :--- | :--- |
| `AnnotationLevel` | `GithubAnnotationLevel` | `@effected/cli-kit` |
| `MainOptions` | `CliMainOptions` | `@effected/cli-kit` |
| `RunOptions` | `CliTestRunOptions` | `@effected/cli-kit/testing` |

**Migration:** rename the type imports.

### `DurationWordsOptions` and `DurationWordsUnit` are no longer re-exported

Both types belong to `@effected/kit`. `Fmt.durationWords` accepts the same options as before.

**Migration:** import them from `@effected/kit`, and add that package to your own manifest. It is a regular dependency of `@effected/cli-kit`, not a peer, so your project does not get it by installing `cli-kit`.

```typescript
import type { DurationWordsOptions, DurationWordsUnit } from "@effected/kit";
```
