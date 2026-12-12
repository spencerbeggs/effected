---
"@effected/runtimes": minor
---

## Features

### A runtime distribution says where its checksum is

`RuntimeDistribution` from `@effected/runtimes/distribution` gains an optional `checksum`, a new `RuntimeChecksumSource` of `{ url, name }`. It names the publisher's checksum file for the archive and the archive's entry in that file. The subpath stays pure: this is a location, not a digest.

* Node.js names the release's `SHASUMS256.txt`, for every release from `16.0.0` on, `/dist`'s alpha builds included
* Bun names the release's `SHASUMS256.txt` asset, for every release from `1.0.0` on
* Deno names the archive's own `.zip.sha256sum` asset from `2.0.1` on. Before `2.0.1` the key is absent: 1.x publishes no checksum, and the `.sha256sum` assets of 2.0.0 hash the executable, not the zip

### Fetch the digest with `RuntimeChecksum.sha256`

A new subpath, `@effected/runtimes/checksum`, fetches the file and answers the archive's SHA-256 as 64 lowercase hex digits, ready for `ToolInstaller.provisionArchive`'s `sha256`. Its only requirement is `HttpClient`. Like `./distribution`, it imports none of the resolvers, the GitHub client or the bundled snapshots, so an action bundle can carry it.

```ts
import { RuntimeChecksum } from "@effected/runtimes/checksum";
import { RuntimeDistribution } from "@effected/runtimes/distribution";
import { Effect, Option } from "effect";

const program = Effect.gen(function* () {
  const node = yield* RuntimeDistribution.resolve("node", { version: "24.11.0", os: "linux", arch: "x64" });
  const sha256 = Option.getOrUndefined(yield* RuntimeChecksum.sha256(node));
  return { ...node, sha256 };
});
```

The three outcomes are kept apart, so a caller can fall back on a fetch failure without mistaking it for a missing checksum:

* `Option.none()`, with no request, when the publisher ships no checksum for the release
* `ChecksumFetchError` when the file could not be fetched: `reason` is `network`, `timeout`, `status` or `too-large`
* `ChecksumFileError` when the file arrived but does not name exactly one valid digest for the archive: `reason` is `malformed` (with the `line`), `missing` or `ambiguous`

It reads `sha256sum` lines, and the PowerShell `Get-FileHash` blocks that Deno publishes for its Windows archives. Each attempt has 10 seconds for the response and its body. The body is capped at 64 KiB, checked against `content-length` and counted as the body arrives. A network failure, a timeout, a `5xx` or a `429` is retried twice, backing off from 500 ms. The statics `RuntimeChecksum.timeout`, `maxBytes` and `retries` state these bounds. Every attempt counts in the package's HTTP metrics, and the operation runs in the span `effected.runtimes.RuntimeChecksum.sha256`.
