---
id: "0095"
title: "github-actions: TestActionCacheService scopes entries by ref like the real service, and each entry carries its ref"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.45.0"
detect: ["TestActionCacheService"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-tools-build-inplace"]
closes: [1686]
---

`TestActionCacheService` in `@effected/github-actions` now models the cache service's ref scoping. Each saved entry records the ref of the runtime token the save carried, and a restore searches the caller's own ref first and then the default branch, never a sibling ref. `make` takes an optional `{ defaultBranch }` (default `refs/heads/main`), the shape gains `envAt(ref)` (the two cache variables with a token scoped to that ref) and `defaultBranch`, and `envFor(origin, ref?)` takes a ref. A token for a ref the double never issued answers 401.

`env` keeps its old value and is the default branch's, so a test that uses only `env` sees the same hits and misses as before. Check each match for:

- **An assertion over `entries()` with `deepStrictEqual`** against a literal: each entry now carries `ref`. Add it, or compare the fields you mean.
- **A test of cross-branch behaviour** that relied on every save being visible everywhere: build a second environment with `envAt("refs/pull/12/merge")` and assert what the real service would answer.

Check each shape against the installed `.d.ts`.
