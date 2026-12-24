---
id: "0030"
title: "github-actions: ActionCache.save looks the key up before it packs"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.47.0"
detect: ["ActionCache"]
exclude: ["*.md"]
changesets: ["github-actions-cache-lookup-before-packing"]
---

- `save` answers `"exists"` for a taken key after one request, before it runs `tar`. Remove a lookup of your own that only guarded a `save`; jobs that finish together still both pack.
- `"exists"` can now name the default branch's entry, or a pull request's base branch's. Find every `save` whose key is a `string` and whose restore had restore keys: a branch that holds an older entry of its own is told `"exists"` there, saves nothing and keeps restoring the older one. Pass the `CacheKey` the restore used, or keep the string and pass `{ restoreKeys }` with the same list. A post phase that persisted only the key's text has to persist the ladder too.
- In a test over `TestActionCacheService`, a `save` adds one `GetCacheEntryDownloadURL` in front of its other calls. Update assertions on `calls()`, and arm `missNextLookups` with one more where the test needs the save to reach the reservation.
