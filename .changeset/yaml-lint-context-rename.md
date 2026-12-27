---
"@effected/yaml": minor
---

## Breaking Changes

### `LintContext` is now `YamlLintContext`

The context type passed to a YAML lint rule has a new name. Its fields are unchanged. This affects code that writes its own `YamlRule` and names the context type.

**Migration:** rename the type import.

```typescript
import type { YamlLintContext } from "@effected/yaml";
```
