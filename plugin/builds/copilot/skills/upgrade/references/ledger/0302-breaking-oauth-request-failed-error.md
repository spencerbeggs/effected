---
id: "0302"
title: "oauth: OAuthRequestFailed is OAuthClient.OAuthRequestFailedError, _tag and schema identifier included"
kind: breaking
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_])OAuthRequestFailed([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- This is the error of a request that the issuer did not do. Its class name, `name`, `_tag` and schema identifier were `OAuthRequestFailed` and are `OAuthRequestFailedError`. Its message text is unchanged, and no old name remains as an alias.
- Import the `OAuthClient` module from `@effected/oauth`, and write `OAuthClient.OAuthRequestFailedError` for the class.
- The compiler finds an import, a class reference, and a `catchTag` or `_tag` comparison on a value typed as the error. It does not find a string that reaches a parameter typed `string`, such as `Predicate.isTagged(error, "OAuthRequestFailed")`, nor one compared with an untyped value: a `_tag` read from a log, an encoded error or a JavaScript file. Change those, then check tests, snapshots, saved log and trace queries and alerts. A check that the old name is absent passes for the wrong reason until it names the new one.
- **Move all installed copies of `@effected/oauth` together**, and check with `pnpm why -r @effected/oauth` that one version is left. A `Session` knows its client's errors by `_tag`. Where the client comes from one version and the `Session` from the other, no failed refresh counts as harmless any more. One that was `not_sent` because the person was offline, or that the issuer refused without spending the token, leaves the sign-in `in_doubt`, and the person must sign in again. The refresh token is not sent a second time, unless `resendWithin` allows it. The compiler refuses such a pair, so do not cast it away: a cast, or JavaScript, lets it through.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
