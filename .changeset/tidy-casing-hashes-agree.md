---
"@effected/images": minor
---

## Breaking Changes

`ImageCacheKey` now types its digest as `Sha256Hex` from `@effected/crypto` and takes its canonical JSON from `StableJson`.

* An upper-case or mixed-case digest is now accepted and lowered. It used to be rejected
* `ImageCacheKey.make({ digest })` needs a branded `Sha256Hex`, so passing a plain `string` is a type error
* The `non-json` detail of `ImageCacheKeyError` now comes from `StableJsonError`

**Migration:** brand the digest where you build the key. A digest you did not compute yourself should go through the schema, which also lowers it.

```ts
import { Sha256Hex } from "@effected/crypto";

const digest = Sha256Hex.make(hexFromYourHasher);
```
