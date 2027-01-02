---
id: "0316"
title: "oauth: a wrapped refresh that fails with an error of exchange or revoke leaves the sign-in in doubt"
kind: behaviour
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["[.][.][.].*,[[:space:]]*(async[[:space:]]+)?refresh[[:space:]]*([:(<,}]|$)", "^[[:space:]]*(async[[:space:]]+)?refresh[[:space:]]*([:(<,}]|$)", "operation[[:space:]]*:[[:space:]]*[\"'`]{1}(exchange|revoke)[\"'`]"]
exclude: ["*.md"]
---

This applies to a program that gives `Session.make` a client with a `refresh` of its own, where that `refresh` can fail with an `OAuthRequestFailedError` whose `operation` is `exchange` or `revoke`:

```ts
// before: the sign-in was kept, and the next call refreshed again
const refresh = () =>
  Effect.fail(OAuthRequestFailed.make({ operation: "exchange", reason: "not_sent", message: "offline" }));

// after: say that it was the refresh that was not sent
const refresh = () =>
  Effect.fail(OAuthClient.OAuthRequestFailedError.make({ operation: "refresh", reason: "not_sent", message: "offline" }));
```

The session looked at the `reason` alone, and for `refused` at the `status` and the error code. It now asks for the operation too, because an error of another request says nothing of the refresh token.

- Two failures changed: `not_sent`, and `refused` with a `status` from 400 to 499 and a `code` other than `invalid_grant`. With the operation `exchange` or `revoke`, each now leaves the refresh pending. That call fails with the same error as before. The next one that needs a refresh fails as `SignInRequiredError` with the reason `in_doubt`, unless `resendWithin` allows one more, and the person has to sign in again.
- With the operation `refresh` both still keep the sign-in. Every other reason left the refresh pending before, and still does.
- Fail with the operation `refresh` only where the refresh token was certainly not sent, or where the issuer itself refused it. Otherwise leave the error as it is: a refresh token that is sent twice can end the sign-in.
- A wrapper that only calls the client's `refresh` is not affected: its errors name `refresh`. Check one that calls `exchange`, `revoke` or another client inside its `refresh`, and lets that failure through.
- The search finds a `refresh` beside a spread, one that begins a line, and each error written with one of the two operations. It also finds a `refresh` of another library, and an error of a real exchange or revocation: leave those. It does not find a `refresh` that is assigned to a copy, as in `copy.refresh = ...`, or an operation that is held in a variable.
