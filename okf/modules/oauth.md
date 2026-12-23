---
type: Module
title: "@effected/oauth"
description: Sign-in for a program that acts for a person (a CLI, a local MCP server) with the OAuth authorization-code flow, PKCE and no client secret. The root holds the grant core over core HttpClient, Digest and SecureRandom, sends each token request once, and runs in Workers and browsers.
status: draft
x-okfit-kind: package
resource: ../../packages/oauth
x-okfit-layer: boundary
tags:
  - architecture
  - security
  - bundle
sources:
  - id: issue-1792
    resource: https://github.com/spencerbeggs/effected/issues/1792
    title: "A public-client OAuth sign-in for CLIs and MCP servers"
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-12-23T00:00:00Z
  - id: core-http-client
    resource: ../../.repos/effect/packages/effect/src/http/HttpClient.ts
    title: "Core HttpClient: preprocess and postprocess, withScope, the client span and its exit"
  - id: http-tracing
    resource: ../../packages/http/src/HttpTracing.ts
    title: "withoutPropagation, core's transform over the client's request effect"
  - id: rfc-7636
    resource: https://www.rfc-editor.org/rfc/rfc7636
    title: "Proof Key for Code Exchange"
  - id: rfc-6749
    resource: https://www.rfc-editor.org/rfc/rfc6749
    title: "The OAuth 2.0 Authorization Framework"
  - id: rfc-7009
    resource: https://www.rfc-editor.org/rfc/rfc7009
    title: "OAuth 2.0 Token Revocation"
generated:
  by: "claude-code/opus-5.6"
  at: 2026-12-23T07:10:52Z
x-okfit-integrity:
  generated:
    body: 2cef6ed44fa3a3ba
---

# `@effected/oauth`

`@effected/oauth` signs a person in from a program that acts for them and cannot keep a secret: the authorization-code flow with PKCE, refresh and revocation.[^issue-1792] [`oidc`](oidc.md) and [`jwt`](jwt.md) are the other side of that exchange, where a server reads and verifies tokens.

## Tier and dependencies

Boundary tier: `HttpClient`, `Digest` and `SecureRandom` come from `R`. `effect` is the only peer. The root's regular dependencies are [`http`](http.md) and [`crypto`](crypto.md). No `node:` import is reachable from the root, and neither is [`files`](files.md) or [`commands`](commands.md): what needs them belongs behind a Node entry point of its own. `__test__/entrypoints.test.ts` holds that per entry.[^owner]

## Modules

| File | Responsibility |
| --- | --- |
| `src/Pkce.ts` | `Pkce.make`, `Pkce.challengeOf`, `Pkce.state` |
| `src/TokenSet.ts` | `TokenSet`, `TokenSet.isExpired`, and `TokenSet.Stored`, the one codec that writes the secrets |
| `src/OAuthError.ts` | `OAuthExpired`, `OAuthRequestFailed`, `OAuthSaveFailed`, `OAuthMetadataError` |
| `src/OAuthClient.ts` | `OAuthClient.make` and the client's four steps |
| `src/internal/tokenRequest.ts` | one form posted once: its limits, its scope and the guard against a repeat |
| `src/internal/neverSent.ts` | whether a transport's error proves that nothing was sent |
| `src/internal/answer.ts` | reading a grant or a refusal out of an answer's text |
| `src/internal/endpoints.ts` | which issuer and endpoint addresses are accepted |

## The rules a request follows

A refresh token is good once at an issuer that rotates it, and a second use can end the whole sign-in. So one call sends one request, with nothing of the caller's added to it:

- The caller's request steps (`mapRequest`, `prependUrl`) do not run, and headers from an ambient `FetchHttpClient.RequestInit` are dropped. The transport and the response steps do apply.
- The request can be read once. A `retry` directly on the caller's client reads it again and is refused. A retry below `transform` or `timeout` is handed a request already read and does send it again; that is a documented limit.
- `HttpTracing.withoutPropagation` wraps the guarded client and never the caller's, because it reads the request once itself and would hide the caller's `retry` from the guard.[^http-tracing]
- No redirect is followed. A limit covers the request and the reading of its answer: 30 seconds unless `timeout` says otherwise, and 64 KiB.
- Each request has a scope of its own, which ends it: an answer refused for its declared length is never read, so nothing else would close its connection.
- Tracing is off inside the request. Core's client span ends a refusal with an error that holds the request, form included, and the body read's span ends with the answer's text.[^core-http-client] The client's own span carries the status and the host instead.

## Failures

`OAuthRequestFailed` has five reasons: `not_sent`, `no_answer`, `refused`, `unreadable_answer` and `not_validated`. `not_sent` is said only where the connection certainly never opened: every cause below the transport's error, the members of an `AggregateError` included, carries a code from a closed list. An error that names a `syscall` counts only for `connect` or a name lookup (`getaddrinfo`, or the `query*` calls of `dns.resolve`), and `ENETUNREACH` and `EHOSTUNREACH` count only from `connect`: a socket that is already open gives them too, with the form perhaps sent. An aggregate has its first member's code and no `syscall`, so its members decide. Everything else without an answer is `no_answer`, where the request may have been acted on. `OAuthExpired` is an `invalid_grant` answered with status 400 to a refresh, or a refresh of a token set with no refresh token. Of an issuer's error only a code matching `^[a-z_]{1,64}$` is kept, and no transport cause is.

Of a grant only a non-empty `access_token` is required, because the issuer has spent the old refresh token by the time it answers. `expires_in` may be a number or a decimal string, floored to whole seconds, and 0 or less is already expired. An `expires_in` that is neither, or that no date can hold, a `refresh_token` that is empty or no string, and a `scope` that is no string count as absent.

Offline, a client with a `retry` of its own directly on it gives `no_answer` where one without gives `not_sent`: the refused repeat hides the first failure. A client without one is recommended.

`refresh` is uninterruptible from its request through `validate` and `save`. A `save` that fails is `OAuthSaveFailed`, which holds the new tokens; one that dies is a defect, and they are lost. A `validate` that fails revokes the new tokens within 5 seconds, best effort, and keeps its own error. An `exchange` interrupted while `validate` runs revokes its tokens the same way. `validate` has the same time limit as a request, 30 seconds unless `timeout` says otherwise, which holds in the uninterruptible region. Past it the new tokens are revoked the same way, `save` is not run, and the step fails as `not_validated`. That is a reason of its own because the issuer did answer: after a refresh the old token is spent and the new one revoked, where `no_answer` leaves both in doubt. `save` has no limit in the client; its caller bounds it. `validate`'s services come from where the client was made, and from the calling step where that has the same one.

## Observability

`effected.oauth.OAuthClient.make`, `.exchange`, `.refresh` and `.revoke` are spans at the default level. The three that send carry `server.address` and `http.response.status_code`. No metric.

[^issue-1792]: <https://github.com/spencerbeggs/effected/issues/1792>
[^owner]: conversation with the repository owner
[^core-http-client]: `.repos/effect/packages/effect/src/http/HttpClient.ts` — `make`, `endSpanWithStatusError`, `withScope`
[^http-tracing]: `packages/http/src/HttpTracing.ts` — `HttpTracing.withoutPropagation`
