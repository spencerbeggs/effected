---
id: "0309"
title: "oauth: ask OAuthClient.isRefreshTokenUnspent whether a refresh token may be sent again"
kind: adopt
shows: none
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(===?|!==?|(^|[^A-Za-z0-9_$])case)[[:space:]]*[\"'`]invalid_grant[\"'`]", "[\"'`]invalid_grant[\"'`][[:space:]]*(===?|!==?)"]
exclude: ["*.md"]
---

Replace your own reading of a failed `OAuthClient.refresh` with the predicate:

```ts
// before
const unspent =
  error._tag === "OAuthRequestFailed" &&
  (error.reason === "not_sent" ||
    (error.reason === "refused" && error.status >= 400 && error.status < 500 && error.error && error.error !== "invalid_grant"));

// after
const unspent = OAuthClient.isRefreshTokenUnspent(error);
```

- It takes any value, and is `true` only for an `OAuthRequestFailedError` of a refresh that was not sent or that the issuer itself refused. It is `false` for an error of `exchange` or `revoke`.
- Keep what you know beside the error. It cannot tell that an earlier refresh with the same token got no answer, that the `HttpClient` has a retry of its own below `transform` or `timeout`, or that your `validate` failed with such an error of another client.
- A program that uses `Session` needs no such check: `Session` makes it.
- `Session` asks for the operation too. Where you give it a wrapped client whose `refresh` fails with an `OAuthRequestFailedError` of `exchange` or `revoke`, the refresh stays pending, and the next call that needs one fails as `SignInRequiredError` with the reason `in_doubt`. Fail with an error of `refresh` where the refresh token was not sent.
- The search finds each comparison with `invalid_grant`. One that only asks whether the sign-in has ended is not this check: for that, catch `OAuthExpiredError`. It does not find the code in a constant, a `Set` or a list, nor a check of `not_sent` alone.
