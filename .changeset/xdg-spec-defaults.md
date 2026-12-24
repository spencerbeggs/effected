---
"@effected/xdg": minor
---

## Features

### `specDefaults`

`AppDirsOptions.specDefaults` gives each directory kind the XDG Base Directory specification's own default when no override, XDG variable or native directory applies: `~/.config`, `~/.local/share`, `~/.cache` and `~/.local/state`, each followed by the namespace. It is off by default, and `fallbackDir` has no effect beside it.

```ts
import type { AppDirsOptions } from "@effected/xdg";

const options: AppDirsOptions = { namespace: "myapp", specDefaults: true };
```

Turning it on for an application that already stores files moves its directories, and nothing is migrated.
