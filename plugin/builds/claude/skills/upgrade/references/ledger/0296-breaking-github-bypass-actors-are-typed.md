---
id: "0296"
title: "github: the bypass_actors of a ruleset is an array of Ruleset.BypassActor, not unknown"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])bypass_actors([^A-Za-z0-9_]|$)"]
---

`bypass_actors` in the payload of `Ruleset.upsert` was `unknown`, so any value compiled and went to GitHub. It is now an array of `Ruleset.BypassActor`:

```ts
// before: a loose value
const bypass_actors = [{ actor_id: id, actor_type: "Team", bypass_mode: "always" }];

// after: a typed one
const bypass_actors: ReadonlyArray<Ruleset.BypassActor> = [
  { actor_id: id, actor_type: "Team", bypass_mode: "always" },
];
```

- `actor_type` is `"Integration"`, `"OrganizationAdmin"`, `"RepositoryRole"`, `"Team"`, `"DeployKey"` or `"User"`. `bypass_mode` is `"always"`, `"pull_request"` or `"exempt"`, and GitHub reads `"always"` when it is absent.
- `actor_id` is a number, or `null` for a `"DeployKey"`. It may be absent for an `"OrganizationAdmin"`, whose id GitHub ignores.
- An array built outside the call widens `actor_type` to `string` and no longer compiles. Annotate it with the type, as above, or write it in the call.
- **An `Option` from `Ruleset.roleId` is not an id, and no longer compiles as one.** Unwrap it: entry 0291 shows how.
- Where the actors come from a settings file, decode them with a schema that has the same literals. Do not cast: a cast lets a wrong value reach GitHub again.
- `conditions` and `rules` are still `unknown`, and what is sent is unchanged.
