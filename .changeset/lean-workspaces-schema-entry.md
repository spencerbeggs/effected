---
"@effected/workspaces": minor
---

## Features

### `@effected/workspaces/schema`, the release schemas with no IO

A new subpath for reading a workspace's publish and versioning shape in a Cloudflare Worker or any other runtime without Node. Its JavaScript reaches `effect` alone: no `node:` module and no other kit package.

* Exports `PublishConfig`, `PublishTarget`, `VersioningStrategy`, `VersioningStrategyType`, `ReleaseTag`, `TrackingTag`, `TagStyle` and `classifyTag`
* Each is the same object the root entry exports, so a value decoded through `./schema` is an instance of the root's class
* `PublishConfig` now lives in its own module, and `VersioningStrategy.detect` reaches `WorkspaceDiscovery` through its service key, so neither pulls the discovery, glob or lockfile modules into the entry

```ts
import { PublishConfig } from "@effected/workspaces/schema";
import { Schema } from "effect";

const config = Schema.decodeUnknownSync(PublishConfig)({ access: "public" });
```
