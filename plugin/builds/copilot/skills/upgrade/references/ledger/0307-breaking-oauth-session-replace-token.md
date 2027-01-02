---
id: "0307"
title: "oauth: session.refused(token) is session.replaceToken(token)"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_$.])([A-Za-z0-9_$]+[.])*[A-Za-z0-9_$]*[Ss]ession[)]*[?!]?[.]refused[[:space:]]*[(]", "(^|[^A-Za-z0-9_$.])(this[.])?([A-Za-z0-9_$]*S|s)ession[?!]?[.]refused([^A-Za-z0-9_$.(\"'`]|$)", "[Ss]ession[)]*[?]?[.]?[[][\"']refused[\"'][]]"]
exclude: ["*.md"]
---

Read entry 0312 first: it gives the order of the work and the imports.

Rename the method of a `Session` from `@effected/oauth/node`:

```ts
// before
const next = yield* session.refused(token);

// after
const next = yield* session.replaceToken(token);
```

- Only the name changed. It still answers another good token where one is stored already, and sends a refresh where none is. No old name remains as an alias.
- The compiler finds each use on a typed session. It does not find one on an untyped value, in a JavaScript file, or in a test double that is cast to `Session`: give that double a `replaceToken`.
- **The span keeps its name**, `effected.oauth.Session.refused`. Leave dashboards, alerts and trace queries as they are.
- `refused` is also a `reason` of `OAuthRequestFailedError`, `CallbackError` and `OAuthMetadataError`. Those did not change.
- The search asks for a receiver whose name ends in `session`. It does not find another name, such as `auth.refused(token)`, nor a destructured `const { refused } = session`, nor `(yield* Session.make({ client })).refused(token)`, nor a call whose `.refused` stands on a line of its own. The compiler finds them all on a typed session.
