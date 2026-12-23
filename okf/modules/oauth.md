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
  - id: rfc-8414
    resource: https://www.rfc-editor.org/rfc/rfc8414
    title: "OAuth 2.0 Authorization Server Metadata"
  - id: oidc-discovery
    resource: https://openid.net/specs/openid-connect-discovery-1_0.html
    title: "OpenID Connect Discovery 1.0"
  - id: rfc-7009
    resource: https://www.rfc-editor.org/rfc/rfc7009
    title: "OAuth 2.0 Token Revocation"
generated:
  by: "claude-code/opus-5.6"
  at: 2026-12-23T07:50:41Z
x-okfit-integrity:
  generated:
    body: b3b9b98e2b9eeaed
---

# `@effected/oauth`

`@effected/oauth` signs a person in from a program that acts for them and cannot keep a secret: the authorization-code flow with PKCE, refresh and revocation.[^issue-1792] [`oidc`](oidc.md) and [`jwt`](jwt.md) are the other side of that exchange, where a server reads and verifies tokens.

## Tier and dependencies

Boundary tier: `HttpClient`, `Digest` and `SecureRandom` come from `R`. `effect` is the only peer. The root's regular dependencies are [`http`](http.md) and [`crypto`](crypto.md). No `node:` import is reachable from the root or `./testing`, and neither is [`files`](files.md) or [`commands`](commands.md): what needs them belongs behind a Node entry point of its own. `__test__/entrypoints.test.ts` holds that per entry, and that the root does not reach `./testing`.[^owner]

## Modules

| File | Responsibility |
| --- | --- |
| `src/Pkce.ts` | `Pkce.make`, `Pkce.challengeOf`, `Pkce.state` |
| `src/TokenSet.ts` | `TokenSet`, `TokenSet.isExpired`, and `TokenSet.Stored`, the one codec that writes the secrets |
| `src/OAuthError.ts` | `OAuthExpired`, `OAuthRequestFailed`, `OAuthSaveFailed`, `OAuthMetadataError` |
| `src/OAuthClient.ts` | `OAuthClient.make` and the client's four steps |
| `src/OAuthMetadata.ts` | `OAuthMetadata.discover`, the public side of `src/internal/discovery.ts` |
| `src/testing.ts` | the `./testing` entry point, which exports `TestAuthServer` alone |
| `src/TestAuthServer.ts` | an authorization server in memory, behind an `HttpClient` layer |
| `src/internal/request.ts` | one request sent once: its limits, its scope and the guard against a repeat |
| `src/internal/tokenRequest.ts` | one form with secrets posted through it, and `OAuthRequestFailed`'s messages |
| `src/internal/discovery.ts` | an issuer's endpoints from its published metadata |
| `src/internal/neverSent.ts` | whether a transport's error proves that nothing was sent |
| `src/internal/answer.ts` | reading a grant or a refusal out of an answer's text |
| `src/internal/endpoints.ts` | which issuer and endpoint addresses are accepted, and `OAuthMetadataError` |

## The rules a request follows

These hold for the token requests and for a metadata read alike, through one `send`.

A refresh token is good once at an issuer that rotates it, and a second use can end the whole sign-in. So one call sends one request, with nothing of the caller's added to it:

- The caller's request steps (`mapRequest`, `prependUrl`) do not run, and headers from an ambient `FetchHttpClient.RequestInit` are dropped. The transport and the response steps do apply, under the next two rules.
- An answer that `filterStatusOk` or `filterStatus` made a failure of is read as the answer it is: core's `StatusCodeError` holds the response, whose body is read in the same scope and limits. A `retry` on top of the filter, or a step that replaces its error, still hides the status.
- An answer whose `response.request.url` is not the address asked for is not used: `no_answer` for a token request, `refused` for a metadata read. Core's `followRedirects` answers with its last hop's response, and cannot be stopped from outside, so the form has been sent on by then and the warning against it stays. The address is one string without URL params, so it comes back unchanged where nothing redirects. A client whose own step answers with a response to another address is refused as well.
- The request can be read once. A `retry` directly on the caller's client reads it again and is refused. A retry below `transform` or `timeout` is handed a request already read and does send it again; that is a documented limit.
- `HttpTracing.withoutPropagation` wraps the guarded client and never the caller's, because it reads the request once itself and would hide the caller's `retry` from the guard.[^http-tracing]
- No redirect is followed. A limit covers the request and the reading of its answer: 30 seconds unless `timeout` says otherwise, and 64 KiB.
- Each request has a scope of its own, which ends it: an answer refused for its declared length is never read, so nothing else would close its connection.
- Tracing is off inside the request. Core's client span ends a refusal with an error that holds the request, form included, and the body read's span ends with the answer's text.[^core-http-client] The client's own span carries the status and the host instead.

## The issuer's metadata

`OAuthClient.make` without `endpoints` reads them once, by the same step as `OAuthMetadata.discover`. Endpoints given by hand send nothing.

- RFC 8414's address is asked first, with `/.well-known/oauth-authorization-server` before the issuer's path, and only a 404 leads to OpenID Connect Discovery's, with `/.well-known/openid-configuration` after the path.[^rfc-8414] [^oidc-discovery] Any other status, a redirect included, ends the read.
- Both specifications leave one slash that ends the path out of the address, and both require the document's `issuer` to be identical to the one asked for. So `https://issuer.example.com/a/` and `https://issuer.example.com/a` ask the same address, and the document is good for the one it names.
- The issuer is checked before anything is sent, and every endpoint of the document by the rule for endpoints given by hand: https, or http on a loopback host for an issuer that is itself http on one.
- A list of challenge methods without `S256` is refused. No list is accepted, although RFC 8414 reads that as no PKCE, because an issuer that supports it may leave the list out.
- A revocation endpoint may be missing. One that is no text makes the document malformed, since dropping it would turn revocation off unseen.
- A connection lost while a 200's document is read is `unreachable`. A document that is too long or not UTF-8 is `malformed`. A token request calls all three `unreadable_answer`.
- An issuer has no query or fragment. Neither they nor a user name are in the addresses, and the document must still name the issuer in full.
- The time limit is for each request, so a read that needs both addresses may take twice as long.

`OAuthMetadataError` shows the issuer's origin and path alone, and no text of an answer.

## Failures

`OAuthRequestFailed` has five reasons: `not_sent`, `no_answer`, `refused`, `unreadable_answer` and `not_validated`. `not_sent` is said only where the connection certainly never opened: every cause below the transport's error, the members of an `AggregateError` included, carries a code from a closed list. An error that names a `syscall` counts only for `connect` or a name lookup (`getaddrinfo`, or the `query*` calls of `dns.resolve`), and `ENETUNREACH` and `EHOSTUNREACH` count only from `connect`: a socket that is already open gives them too, with the form perhaps sent. An aggregate has its first member's code and no `syscall`, so its members decide. The error must also hold the very request object that was given to the client: after a redirect that `followRedirects` took, the failed request is a new object, even at the same address, and the issuer already had the first. Core's `make` and the transports pass that object on unchanged. A `retry` hidden below `transform` sends the same object again, so there `not_sent` may be said of a form whose first attempt arrived; core does not tell the attempts apart, and the docs warn of it. Everything else without an answer is `no_answer`, where the request may have been acted on. `OAuthExpired` is an `invalid_grant` answered with status 400 to a refresh, or a refresh of a token set with no refresh token. Of an issuer's error only a code matching `^[a-z_]{1,64}$` is kept, and no transport cause is.

Of a grant only a non-empty `access_token` is required, because the issuer has spent the old refresh token by the time it answers. `expires_in` may be a number or a decimal string, floored to whole seconds, and 0 or less is already expired. An `expires_in` that is neither, or that no date can hold, a `refresh_token` that is empty or no string, and a `scope` that is no string count as absent.

Offline, a client with a `retry` of its own directly on it gives `no_answer` where one without gives `not_sent`: the refused repeat hides the first failure. A client without one is recommended.

`refresh` is uninterruptible from its request through `validate` and `save`. A `save` that fails is `OAuthSaveFailed`, which holds the new tokens; one that dies is a defect, and they are lost. A `validate` that fails revokes the new tokens within 5 seconds, best effort, and keeps its own error. An `exchange` interrupted while `validate` runs revokes its tokens the same way. `validate` has the same time limit as a request, 30 seconds unless `timeout` says otherwise, which holds in the uninterruptible region. Past it the new tokens are revoked the same way, `save` is not run, and the step fails as `not_validated`. That is a reason of its own because the issuer did answer: after a refresh the old token is spent and the new one revoked, where `no_answer` leaves both in doubt. `save` has no limit in the client; its caller bounds it. `validate`'s services come from where the client was made, and from the calling step where that has the same one.

## The testing entry point

`TestAuthServer.make` answers a server with its state in memory and an `HttpClient` layer that reaches nothing else, so a test runs the real `OAuthClient`, metadata read included. `make` is no Effect and the layer needs nothing: the challenge is computed over WebCrypto, which every runtime of the package has, and not by `Pkce`, whose faults it would otherwise repeat.

- It is as strict as an issuer may be. A code is bound to its client, `redirect_uri` and challenge and is good once. A second use of a code, or of a rotated refresh token, ends the sign-in with every token of it, as RFC 6749 advises for codes.[^rfc-6749] With `graceMs`, one second use of a refresh token within that time is answered with tokens of its own, and those of the first use stay good.
- A request is one `POST` of one form with no query and no field twice, and a verifier has the length and characters of RFC 7636.[^rfc-7636] Anything else is `invalid_request`.
- `requests` holds every request to the token and revocation endpoints, matched by origin and path, so a token that reached them in another shape is seen too. One that names no known grant is `unknown`. Query fields are among the form's, a repeated field is the list of its values, and `unreadable` is the text of a body that is no form, or the kind of one that is neither text nor bytes.
- `signInEnded` says only that the server ended a sign-in for a second use. A revocation is the client's own doing and does not count, so a test that signs out can still assert `false`. It stays `false` too where a token was sent twice and the first use spent nothing, as after `hang` or `refuse`; there `requests` is the proof.
- A request is acted on in one synchronous step after everything that is awaited, so of two fibers with one token exactly one is first. The request is uninterruptible from its arrival, but for the wait of `hang`: a real issuer acts on what arrived, and a client that is interrupted and sends its code again must fail here as it does there.
- `next` queues what happens to later requests to those endpoints, one each, and never touches a metadata read. Only `drop_answer` acts on the request. `offline` fails with a `TransportError` for the very request object, with a refused `connect` as its cause, which is what `not_sent` asks for, and does not record the request.
- `refuse` is 401 `invalid_client`: a code that the client reads neither as an ended sign-in nor, on a revocation, as a token already gone.
- Its codes and tokens are counted, not random, and `requests` shows them in the clear.

What it leaves out is listed in its TSDoc: registration, client secrets, `resource` and `scope` on a token request, an API that checks access tokens, and any age of codes and refresh tokens.

## Observability

`effected.oauth.OAuthClient.make`, `.exchange`, `.refresh` and `.revoke`, and `effected.oauth.OAuthMetadata.discover`, are spans at the default level. `make` opens the last one when it reads the metadata. The four that send carry `server.address` and `http.response.status_code`. No metric.

[^issue-1792]: <https://github.com/spencerbeggs/effected/issues/1792>
[^owner]: conversation with the repository owner
[^core-http-client]: `.repos/effect/packages/effect/src/http/HttpClient.ts` — `make`, `endSpanWithStatusError`, `withScope`
[^http-tracing]: `packages/http/src/HttpTracing.ts` — `HttpTracing.withoutPropagation`
[^rfc-6749]: <https://www.rfc-editor.org/rfc/rfc6749> — section 4.1.2
[^rfc-7636]: <https://www.rfc-editor.org/rfc/rfc7636> — section 4.1
[^rfc-8414]: <https://www.rfc-editor.org/rfc/rfc8414> — sections 3.1 to 3.3
[^oidc-discovery]: <https://openid.net/specs/openid-connect-discovery-1_0.html> — sections 4.1 and 4.3
