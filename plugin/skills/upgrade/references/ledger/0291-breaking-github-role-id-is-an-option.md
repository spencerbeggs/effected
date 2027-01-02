---
id: "0291"
title: "github: Ruleset.roleId answers an Option, none for a role the organization does not have"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["[.]roleId\\(", "(^|[^A-Za-z0-9_])rulesets?[.]roleId([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])roleId:[[:space:]]*\\(", "organization role '"]
---

`Ruleset.roleId(name)` answered the id, and failed for a name the organization does not have. It now answers `Option.some(id)`, or `Option.none()` for such a name.

```ts
// before
const id = yield* rulesets.roleId("security_manager");

// after, where the role must exist: fail with an error of your own
const id = yield* rulesets.roleId("security_manager").pipe(
  Effect.flatMap(Option.match({
    onNone: () => Effect.fail(new UnknownRoleError({ name: "security_manager" })),
    onSome: Effect.succeed,
  })),
);
```

- **Remove the recovery for a missing role.** It failed with `GitHubError` of kind `"notFound"` and `status: 404`, though GitHub had answered the list. A `catchIf` or `catchTag` that turned that into a default still compiles, and no longer runs for a missing role. Move its body to the `none` case.
- What is left of `"notFound"` is GitHub's 404 for the list, such as for an owner that is a user. A 403 for a missing permission is still `"unauthorized"`. Neither is ever `none`, so do not read one as a missing role.
- The `reason` listed the names there are (`organization role 'x' in 'acme' (available: a, b)`). Nothing carries that list now. To show it, read `GET /orgs/{org}/organization-roles` with `client.requestDecoded`, and a schema that holds `roles` with an `id` and a `name` each.
- An override in `makeTest` or `layerTest` answers the `Option` too: `roleId: () => Effect.succeed(Option.some(5))`.
- The compiler finds an id that goes where a `number` is declared. **It does not find the id of a bypass actor**: the `bypass_actors` of `Ruleset.upsert` is `unknown`, so an `Option` as its `actor_id` compiles and the request sends the `Option` in place of the id. Unwrap the `Option` before you put the id in `bypass_actors`, and follow every hit to where the id is used. A template string hides it the same way.
- `Ruleset.teamId` is unchanged: a slug GitHub does not know fails with `"notFound"`.
