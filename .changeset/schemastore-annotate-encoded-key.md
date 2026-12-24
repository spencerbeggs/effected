---
"@effected/schemastore": minor
---

## Features

### `annotateEncodedKey`

A generated JSON Schema document describes the encoded side of a schema, while `annotateKey` annotates the decoded side. A `description` on a key whose schema has an encoding, such as a `Schema.Class` or `NumberFromString`, was therefore missing from the document. The new `annotateEncodedKey` annotates the encoded side of a struct key or tuple element:

```ts
import { annotateEncodedKey } from "@effected/schemastore";
import { Schema } from "effect";

const Config = Schema.Struct({
  retries: Schema.NumberFromString.pipe(annotateEncodedKey({ description: "How many times to retry" })),
});
```

Keep `messageMissingKey` on `annotateKey`, which is what decoding reports.
