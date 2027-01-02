---
id: "0301"
title: "oauth: OAuthExpired is OAuthClient.OAuthExpiredError, _tag and schema identifier included"
kind: breaking
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_])OAuthExpired([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- This is the error of a refresh whose sign-in has ended. Its class name, `name`, `_tag` and schema identifier were `OAuthExpired` and are `OAuthExpiredError`. Its message text is unchanged, and no old name remains as an alias.
- Import the `OAuthClient` module from `@effected/oauth`, and write `OAuthClient.OAuthExpiredError` for the class.
- The compiler finds an import, a class reference, and a `catchTag` or `_tag` comparison on a value typed as the error. It does not find a string that reaches a parameter typed `string`, such as `Predicate.isTagged(error, "OAuthExpired")`, nor one compared with an untyped value: a `_tag` read from a log, an encoded error or a JavaScript file. Change those, then check tests, snapshots, saved log and trace queries and alerts. A check that the old name is absent passes for the wrong reason until it names the new one.
- **Move all installed copies of `@effected/oauth` together**, and check with `pnpm why -r @effected/oauth` that one version is left. A `Session` knows its client's errors by `_tag`. Where the client comes from one version and the `Session` from the other, an ended sign-in is not recognized: the store is not cleared, the call fails with the client's own error and not with `SignInRequiredError` and the reason `expired`, and each later call says `in_doubt`. The refresh token is not sent a second time, unless `resendWithin` allows it. The compiler refuses such a pair, so do not cast it away: a cast, or JavaScript, lets it through.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
