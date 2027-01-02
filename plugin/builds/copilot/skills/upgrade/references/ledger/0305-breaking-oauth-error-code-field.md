---
id: "0305"
title: "oauth: the issuer's error code is code, not error, on OAuthRequestFailedError and CallbackError"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_])(OAuthRequestFailed|OAuthRequestFailedError|CallbackError)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(e|err|error|failure|cause|refused|refusal)[?]?[.]error([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])error[\"']?[]]?[[:space:]]*[!=]==?[[:space:]]*[\"'](invalid_[a-z_]+|access_denied|unauthorized_client|unsupported_[a-z_]+|server_error|temporarily_unavailable|slow_down)[\"']"]
exclude: ["*.md"]
---

Read entry 0312 first: it gives the order of the work and the imports.

Read `code` where you read `error`:

```ts
// before
Effect.catchTag("CallbackError", ({ reason, error }) => report(reason, error));

// after
Effect.catchTag("CallbackError", ({ reason, code }) => report(reason, code));
```

- This is the field of `OAuthClient.OAuthRequestFailedError`, which was `OAuthRequestFailed` (entry 0302), and of `LoopbackCallback.CallbackError` from `@effected/oauth/node`. What it holds, when it is there and the message text are unchanged.
- The code that says whether a refresh token may be sent again reads this field: `refused`, a `status` from 400 to 499, and a `code` other than `invalid_grant`. Where `error` is still read untyped, it is `undefined`, and a refusal that left the refresh token good looks like one that gave no code.
- In `CallbackError`, `code` is the issuer's error code, such as `access_denied`. It is never the authorization code, which the listener answers as its own `code` and which no error holds.
- The compiler finds a read, a destructuring and a `make` on a typed error. It does not find an error that was stored or logged and is read back by key, a log or trace query on the field, a snapshot, or a JavaScript file.
- Look at `CallbackError` above all: its `_tag` did not change, so nothing else shows the difference. An encoded one that an earlier version wrote still decodes, and its code is dropped without a word. Rename `error` to `code` in what you stored before you decode it.
- Nothing changes on the wire. The issuer's answer, the callback's query and the responses of `TestAuthServer` still have the parameter `error`, as OAuth says.
- The search finds every use of the two classes, and every `.error` of a value with a usual name. Most of the latter belong to something else, and other libraries have a `CallbackError` too. Skip those.
