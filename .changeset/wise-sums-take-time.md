---
"@effected/runtimes": minor
---

## Breaking Changes

### `RuntimeChecksum.sha256` returns `Sha256Hex` and accepts any digest case

`RuntimeChecksum.sha256` now answers `Option<Sha256Hex>` instead of `Option<string>`, so code that stored the digest in a `string` variable keeps compiling but code that declared `Option<string>` for the result may need its annotation widened or removed.

* Upper-case and mixed-case digests are now accepted and lowered. They used to fail as malformed
* A checksum file that is not valid UTF-8 now fails `ChecksumFileError` with reason `malformed` and no line number
* The `ChecksumFetchError` timeout message no longer names a fixed 10 s, because the bound is now per call

**Migration:** annotate the result as `Option<Sha256Hex>` (import the type from `@effected/crypto`), or leave it unannotated. A caller that matched on the old timeout message text should match on `reason` instead.

## Features

`RuntimeChecksum.sha256(distribution, options?)` takes per-call bounds through the new `RuntimeChecksumOptions` type. Each defaults to the matching static on `RuntimeChecksum`, and an invalid value is a defect.

```ts
import { RuntimeChecksum } from "@effected/runtimes";

const digest = RuntimeChecksum.sha256(distribution, { timeout: "30 seconds", retries: 1 });
```
