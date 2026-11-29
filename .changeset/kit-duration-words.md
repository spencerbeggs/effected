---
"@effected/kit": minor
---

## Features

`DurationWords.format` writes a duration in words, such as `2 hours 30 minutes`, so a library with no CLI dependency can phrase a timeout the way a CLI does. It is the function previously implemented as `Fmt.durationWords` in `@effected/cli-kit`, with the same `parts` and `smallest` options.

```ts
import { DurationWords } from "@effected/kit";
import { Duration } from "effect";

DurationWords.format(Duration.minutes(150)); // "2 hours 30 minutes"
DurationWords.format("90 seconds", { parts: 1 }); // "1 minute"
```
