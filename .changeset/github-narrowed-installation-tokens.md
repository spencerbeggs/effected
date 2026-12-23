---
"@effected/github": minor
---

## Breaking Changes

`InstallationTokenStore` has a string key. `get(key)` and `set(key, encoded, ttl)` took the installation id as a number, and now take a `string`: the id in decimal for a token that is not narrowed, and the id, a colon and 16 hexadecimal digits for a narrowed one. A store that builds its own key from the argument keeps finding the tokens it holds.

```ts
import type { InstallationTokenStoreShape } from "@effected/github";
import { Effect, Option } from "effect";

declare const kv: { get(key: string): Promise<string | null> };

// before: get: (installationId: number) => ...
const get: InstallationTokenStoreShape["get"] = (key) =>
  Effect.promise(() => kv.get(`token:${key}`)).pipe(Effect.map(Option.fromNullOr));
```

`GitHubAppError` has a new `kind`, `"permission"`, so an exhaustive match on `kind` needs a case for it.

## Features

* `TokenRequest` takes `permissions`, and `repositories` or `repositoryIds`, to narrow an installation token. `token`, `scopedToken`, `cachedToken`, `clientLayer` and `cachedClientLayer` all take them. An empty map or list, a malformed value, and names together with ids are refused before anything is sent. The request is copied when a call starts
* `clientLayer` copies the whole request when it builds, `appId` and `privateKey` included, so a changed key needs a new layer
* An `installationId` that is not a positive safe integer is refused before anything is sent, and `cachedToken` refuses a missing one
* `cachedToken` caches per installation and scope, and answers a request only with a token that was asked for with the same scope
* `GitHubAppError` of kind `"permission"` says that the installation lacks a permission that was asked for, or has it at a lower level
* `GitHubAppError` has an optional `status`: GitHub's HTTP status, when GitHub answered with a failure
* Every `InstallationTokenStore` key of an installation is its id, alone or followed by a colon. A store can delete an installation's tokens by the exact id and the prefix `<id>:`. The prefix without the colon also matches other installations, such as 421 for 42
* `InstallationTokenStore.layerMemory` drops expired entries when it writes
