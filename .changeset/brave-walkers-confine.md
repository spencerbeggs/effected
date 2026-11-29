---
"@effected/walker": minor
---

## Breaking Changes

`PathEscapeReason` gains a new member, `"baseUnresolvable"`, and `"unresolvable"` now means only that the candidate failed to resolve. A `confineReal` or `confineRealSync` call whose trusted base could not be resolved (a permission error, a link loop, a dangling link) used to report `"unresolvable"`; it now reports `"baseUnresolvable"`, with the failure still in `cause`. A base that does not exist yet is not unresolvable and resolves lexically as before.

Migration: an exhaustive `switch` over `PathEscapeReason` needs a `"baseUnresolvable"` case, and code that treated `"unresolvable"` as "something is wrong with the base or the candidate" should handle the two reasons separately. The base failing is the caller's own directory going wrong; the candidate failing is a path that cannot be verified.

```ts
import { confineReal } from "@effected/walker";
import { Effect } from "effect";

const checked = confineReal("/repo", candidate).pipe(
  Effect.catchTag("PathEscapeError", (error) =>
    error.reason === "baseUnresolvable"
      ? Effect.die(error) // the caller's own base is broken
      : Effect.fail(error), // the candidate could not be verified
  ),
);
```

## Features

### Accept the base itself with `allowBase`

New `ConfineOptions { allowBase?: boolean }` is accepted as a trailing argument by `confineRelativeResult`, `confineRelative`, `confineReal` and `confineRealSync` (after `ops` on the sync form). With `allowBase: true`, a candidate that names the base itself (`""`, `.`, `og/..`, or for `confineReal` any path whose real location is the base's) succeeds with the base instead of failing as `empty`. The default stays `false`. Turn it on for a read boundary a caller may name the root of.
