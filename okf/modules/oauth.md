---
type: Module
title: "@effected/oauth"
description: Sign-in for a program that acts for a person (a CLI, a local MCP server) with the OAuth authorization-code flow, PKCE and no client secret. The root holds the grant core over core HttpClient, Digest and SecureRandom, sends each token request once, and runs in Workers and browsers. A Node entry receives the callback on the loopback address, opens the browser, stores the sign-in in a private or keychain-encrypted file and shares it between processes.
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
  - id: owner-with-lock
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2027-01-02T00:00:00Z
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
  - id: rfc-8252
    resource: https://www.rfc-editor.org/rfc/rfc8252
    title: "OAuth 2.0 for Native Apps"
  - id: node-spawner
    resource: https://github.com/Effect-TS/effect
    title: "NodeChildProcessSpawner in @effect/platform-node-shared 4.2.1: releaseProcess and unref"
  - id: commands-run
    resource: ../../packages/commands/src/Run.ts
    title: "Run.detach, which answers a pid and no exit, and Run.detachSettled, which watches for an early one"
  - id: keychain-probe
    resource: conversation with the repository owner
    title: "The keychain programs tried on macOS 27.3.1 and in a debian:stable-slim container, on throwaway items"
    last_modified: 2026-12-23T00:00:00Z
  - id: files-atomic
    resource: ../../packages/files/src/AtomicFile.ts
    title: "AtomicFile.write (mode, links) and AtomicFile.withLock (owner, staleAfter, clockSkew)"
  - id: rfc-8707
    resource: https://www.rfc-editor.org/rfc/rfc8707
    title: "RFC 8707: Resource Indicators for OAuth 2.0"
  - id: rfc-9207
    resource: https://www.rfc-editor.org/rfc/rfc9207
    title: "RFC 9207: OAuth 2.0 Authorization Server Issuer Identification"
  - id: rfc-9113
    resource: https://www.rfc-editor.org/rfc/rfc9113
    title: "RFC 9113: HTTP/2"
  - id: rfc-7009
    resource: https://www.rfc-editor.org/rfc/rfc7009
    title: "OAuth 2.0 Token Revocation"
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T20:18:44Z
x-okfit-integrity:
  generated:
    body: 6f9578486d070de2
---

# `@effected/oauth`

`@effected/oauth` signs a person in from a program that acts for them and cannot keep a secret: the authorization-code flow with PKCE, refresh and revocation.[^issue-1792] [`jwt`](jwt.md) is the other side of that exchange, where a server reads and verifies tokens.

## Dependencies and IO

`HttpClient`, `Digest`, `SecureRandom` and, for `./node`, `ChildProcessSpawner`, `FileSystem`, `Path` and `Aead` come from `R`. `effect` is the only peer. The root's regular dependencies are [`http`](http.md), [`crypto`](crypto.md) and [`telemetry`](telemetry.md). No Node module is reachable from the root or `./testing`, and neither is [`files`](files.md) or [`commands`](commands.md): what needs them belongs behind `./node`. `__test__/entrypoints.test.ts` holds that per entry, that the root does not reach `./testing`, and that `./node` imports no platform package.[^owner] `files` writes and locks the store's file, and `commands` runs the keychain programs.

## Modules

Each entry lists namespaces and nothing else, by [the module shape](../conventions/module-shape.md): `OAuthClient`, `OAuthMetadata`, `Pkce` and `TokenSet` from the root, each with a subpath of its own, `Browser`, `LoopbackCallback`, `Session` and `TokenStore` from `./node`, and `TestAuthServer` from `./testing`. The modules behind `./node` and `./testing` have no subpath. So a consumer that emits declarations and exports an effect built on `Session.make`, with no annotation, meets TS2883 wherever the inferred type names a type of `./node` whose module the file does not import. It imports the entry as one namespace, or annotates the export. `__test__/integration/built-package.int.test.ts` compiles both forms against the built package, and the form that fails.

`OAuthClient.OAuthClient` and `Session.Session` are interfaces, and each `make` answers a plain object, so `{ ...client, refresh }` has the type of a client.

| File | Responsibility |
| --- | --- |
| `src/Pkce.ts` | `Pkce.make`, which answers a `Pkce.Pair`, `Pkce.challengeOf` and `Pkce.makeState` |
| `src/TokenSet.ts` | `TokenSet.isExpired`, and the public side of `src/internal/tokenSet.ts` |
| `src/OAuthClient.ts` | `OAuthClient.make` and the client's four steps, `callbackIssuer`, `isRefreshTokenUnspent`, `OAuthExpiredError`, `OAuthRequestFailedError` and `OAuthSaveFailedError` |
| `src/OAuthMetadata.ts` | `OAuthMetadata.discover`, the public side of `src/internal/discovery.ts`, with `Endpoints` and `OAuthMetadataError` |
| `src/testing.ts` | the `./testing` entry point, which lists `TestAuthServer` alone |
| `src/testing/TestAuthServer.ts` | an authorization server in memory, behind an `HttpClient` layer |
| `src/node.ts` | the `./node` entry point |
| `src/node/LoopbackCallback.ts` | `LoopbackCallback.listen`, its `Listener` and `CallbackError`, and which request counts as the callback |
| `src/node/Browser.ts` | `Browser.open`, `BrowserError` |
| `src/node/TokenStore.ts` | the service `TokenStore.TokenStore`, its four layers, the double `makeTest` with `layerTest`, `TokenStoreError` and `SignInRecord` |
| `src/node/Session.ts` | `Session.make`, the interface `Session.Session` and `SignInRequiredError`: one stored sign-in, used and refreshed by many processes |
| `src/internal/oauthError.ts` | `OAuthRequestFailedError`, `OAuthMetadataError` and `isRefreshTokenUnspent`, which the modules above publish by name |
| `src/internal/tokenSet.ts` | the class `TokenSet.TokenSet`, `TokenSet.FromStored`, the one codec that writes the secrets, and `TokenSet.Stored`, the type of what it writes |
| `src/internal/identity.ts` | which sign-in a store and a client are for: the text that names the file, and the comparison in `Session.make` |
| `src/internal/mark.ts` | a value put on one of this package's objects under a registered symbol, redacted, and read back with care |
| `src/internal/callbackIssuer.ts` | the mark for the issuer that a client's callback must come from |
| `src/node/internal/preflight.ts` | what a store checks before a sign-in begins, which the public service does not show |
| `src/internal/reached.ts` | the two points of a client's step that `Session` hears of and an error does not say |
| `src/node/internal/storeFile.ts` | the store file's name, its two forms and their encryption |
| `src/node/internal/keychain.ts` | the system keychain through `security` and `secret-tool` |
| `src/node/internal/callbackServer.ts` | the HTTP server on `127.0.0.1`: its headers and its close |
| `src/node/internal/platform.ts` | the operating system and `SystemRoot`, references that a test can replace |
| `src/internal/request.ts` | one request sent once: its limits, its scope and the guard against a repeat |
| `src/internal/tokenRequest.ts` | one form with secrets posted through it, and `OAuthRequestFailedError`'s messages |
| `src/internal/discovery.ts` | an issuer's endpoints from its published metadata |
| `src/internal/neverSent.ts` | whether a transport's error proves that nothing was sent |
| `src/internal/answer.ts` | reading a grant or a refusal out of an answer's text |
| `src/internal/endpoints.ts` | which issuer and endpoint addresses are accepted, where an issuer's metadata is, and the function that builds an `OAuthMetadataError` |

## The rules a request follows

These hold for the token requests and for a metadata read alike, through one `send`.

A refresh token is good once at an issuer that rotates it, and a second use can end the whole sign-in. So one call sends one request, with nothing of the caller's added to it:

- The caller's request steps (`mapRequest`, `prependUrl`) do not run, and headers from an ambient `FetchHttpClient.RequestInit` are dropped. The transport and the response steps do apply, under the next two rules.
- An answer that `filterStatusOk` or `filterStatus` made a failure of is read as the answer it is: core's `StatusCodeError` holds the response, whose body is read in the same scope and limits. A `retry` on top of the filter, or a step that replaces its error, still hides the status.
- An answer whose `response.request.url` is not the address asked for is not used: `no_answer` for a token request, `refused` for a metadata read. Core's `followRedirects` answers with its last hop's response, and cannot be stopped from outside, so the form has been sent on by then and the warning against it stays. A redirect back to the same address goes unseen here, and its answer is used. The address is one string without URL params, so it comes back unchanged where nothing redirects. A client whose own step answers with a response to another address is refused as well.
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
- `authorization_response_iss_parameter_supported` becomes `issuerInCallback` on the endpoints, only where it is `true`, so it survives when a program keeps them. Endpoints given by hand without it get the check of an `iss` that is there, and none of a missing one. `null` counts as left out, as some issuers write a field they have nothing to say in. Any other value that is no boolean makes the document malformed, since dropping it would turn the check off unseen.
- A revocation endpoint may be missing. One that is no text makes the document malformed, since dropping it would turn revocation off unseen.
- A connection lost while a 200's document is read is `unreachable`. A document that is too long or not UTF-8 is `malformed`. A token request calls all three `unreadable_answer`.
- An issuer has no query or fragment. Neither they nor a user name are in the addresses, and the document must still name the issuer in full.
- The time limit is for each request, so a read that needs both addresses may take twice as long.

`OAuthMetadataError` shows the issuer's origin and path alone, and no text of an answer.

With endpoints given by hand the type of `make`'s error is `OAuthMetadataError` with the reason `insecure` alone, by an overload.

## Failures

`OAuthRequestFailedError` has five reasons: `not_sent`, `no_answer`, `refused`, `unreadable_answer` and `not_validated`. `not_sent` is said only where the connection certainly never opened: every cause below the transport's error, the members of an `AggregateError` included, carries a code from a closed list. An error that names a `syscall` counts only for `connect` or a name lookup (`getaddrinfo`, or the `query*` calls of `dns.resolve`), and `ENETUNREACH`, `EHOSTUNREACH` and `ETIMEDOUT` count only from `connect`: a socket that is already open gives them too, with the form perhaps sent. Node gives `connect ETIMEDOUT` beside `connect ENETUNREACH` where a machine has no IPv6 route and the IPv4 address is slow. An aggregate has its first member's code and no `syscall`, so its members decide. The error must also hold the very request object that was given to the client: after a redirect that `followRedirects` took, the failed request is a new object, even at the same address, and the issuer already had the first. Core's `make` and the transports pass that object on unchanged. A `retry` hidden below `transform` sends the same object again, so there `not_sent` may be said of a form whose first attempt arrived; core does not tell the attempts apart, and the docs warn of it. Over HTTP/2 "never opened" is not literally true in one case: undici repeats a request by itself after `REFUSED_STREAM`, and where the new connection then fails the answer is `not_sent` although the form had left. The token is unspent all the same, because HTTP/2 lets a server send that code only for a request it has not processed.[^rfc-9113] Everything else without an answer is `no_answer`, where the request may have been acted on. `OAuthExpiredError` is an `invalid_grant` answered to a refresh with a status from 400 to 499, or a refresh of a token set with no refresh token. RFC 6749 has status 400 for it.[^rfc-6749] Others count because the code alone says that the token is dead, and a person then hears at once to sign in again. A 5xx with it is still an answer in doubt. A revocation that is refused in the same way counts as done; `invalid_token` does so with status 400 alone. Of an issuer's error only a code matching `^[a-z_]{1,64}$` is kept, in the field `code`, and no transport cause is.

`OAuthClient.isRefreshTokenUnspent(error)` says whether the refresh token that a failed `refresh` was given may be sent again. It is `true` for an `OAuthRequestFailedError` with `operation: "refresh"` that is `not_sent`, or `refused` with a status from 400 to 499 and a `code` other than `invalid_grant`, and `false` for anything else, an error whose fields throw when they are read included. It asks for the operation because after an exchange or a revocation that was `not_sent` no refresh token was sent, so nothing is proved of one. It goes by the tag and the fields, since the error may come from another installed copy, and it is no type guard: a refinement would take the whole class out of the error channel in the other branch. `Session` decides with the same function, so a program that stores tokens on its own and a session hold to one rule. What it cannot see is in its TSDoc: a `validate` that fails with such an error of another client, a hidden retry, and an earlier refresh still in doubt.

A configured `resource` goes with the authorize URL, the exchange and each refresh, and not with a revocation. RFC 8707 has it for every token request and shows a refresh with it, and the MCP authorization specification asks for it there.[^rfc-8707] An issuer that is not told may answer a refresh with a token for its default API, which the program's own refuses. `invalid_target`, for a resource the issuer does not know, is a refusal like any other: the refresh token is unspent and the sign-in stays.

Of a grant only a non-empty `access_token` is required, because the issuer has spent the old refresh token by the time it answers. `expires_in` may be a number or a decimal string, floored to whole seconds, and 0 or less is already expired. An `expires_in` that is neither, or that no date can hold, a `refresh_token` that is empty or no string, and a `scope` that is no string count as absent.

Offline, a client with a `retry` of its own directly on it gives `no_answer` where one without gives `not_sent`: the refused repeat hides the first failure. A client without one is recommended.

`refresh` is uninterruptible from its request through `validate` and `save`. A `save` that fails is `OAuthSaveFailedError`, which holds the new tokens; one that dies is a defect, and they are lost. A `validate` that fails revokes the new tokens within 5 seconds, best effort, and keeps its own error. An `exchange` interrupted while `validate` runs revokes its tokens the same way. `validate` has the same time limit as a request, 30 seconds unless `timeout` says otherwise, which holds in the uninterruptible region. Past it the new tokens are revoked the same way, `save` is not run, and the step fails as `not_validated`. That is a reason of its own because the issuer did answer: after a refresh the old token is spent and the new one revoked, where `no_answer` leaves both in doubt. `save` has no limit in the client; its caller bounds it. `validate`'s services come from where the client was made, and from the calling step where that has the same one.

## The callback on the loopback address

`LoopbackCallback.listen` binds `127.0.0.1` alone, on a free port unless one is given, and answers the redirect URI, a `state` of its own and `code`.[^rfc-8252] It is Node's `http` server behind a scope, so it needs no platform layer.

- A program that does not know the `state` cannot end the sign-in. One that can list process arguments may read it from the URL while the browser's helper runs, and then send an `error`, or a code of its own, that counts. It never learns the verifier.
- Any program on the machine can reach the port, so only a `GET` of the path with the right `state`, given exactly once, counts. The rest is refused (404, 405, 400) and settles nothing. The right `state` without an `error` and without exactly one `code` is a 400 as well. `ConstantTime.equal` compares the state; no test can show that it is constant-time.
- An `error` settles as `refused`, also beside a `code`. Its text is kept only when it is a single OAuth error code, by the pattern `OAuthRequestFailedError` uses. It is then `CallbackError.code`, which is never the authorization code.
- With `issuer`, which holds the issuer and `issuerRequired` as one pair, a callback with the right `state` whose `iss` is another one, is there twice, or is missing where `issuerRequired`, settles as `issuer_mismatch` before its `code` or `error` is used.[^rfc-9207] It settles and does not wait on: who knows the `state` can end the sign-in anyway, and a person whose program has the issuer written wrongly learns it now and not after five minutes. Both are compared as strings, so a slash at the end counts. The message shows nothing of the request.
- That is the defence against a mix-up: in a program with several issuers a bad one sends the browser on to an honest one with this sign-in's `state` and challenge, and would get the honest one's code with the verifier. An issuer that sends no `iss` and does not announce it leaves such a program exposed. One with a single fixed issuer is not.
- `Session.signIn` always passes the client's issuer. A program that calls `listen` itself passes the pair in `OAuthClient.callbackIssuer(client)`, which is an `Option` so that a client without a mark cannot be taken for one that was checked. The options have a `_tag` that is never set, so that a spread of the `Option` into them, which would bring no issuer, does not compile. At run time `listen` dies where the key `issuer` is there and holds anything else than the pair, `undefined` and `null` included, where `issuerRequired` stands beside it or alone, and where the options are an `Option` or had one that holds a pair spread into them, since each would check less than the caller asked for. An untyped spread of a `none` leaves no key, so it goes unseen and checks nothing. `callbackIssuer` is a function that reads a mark, and not a member of the client: a member would show an issuer that may hold a password to whoever prints the client, and would break the type of a wrapper that lacks it. A client built member by member has no mark, so its callback could not be checked, and `Session.make` dies on it.
- `code` settles once, by the first callback that counts or by the time limit, which runs on the `Clock` from `listen`. The page follows what was settled and not the request: a reload after success still says that it worked, and a callback after the time limit does not. A caller's `page` is therefore shown only for a code.
- A failure to listen on a port is `port_taken`, a permission that is missing included. A `port` that is no port number and a `path` that is no URL path are defects.
- The page's address holds the code. Every answer has `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `nosniff` and a Content-Security-Policy that allows inline styles, for a caller's page, and nothing else.
- Closing stops the listening at once, destroys every connection but those being answered, and gives those up to a second of native time to end, a limit that is an internal reference so that tests need not race it. Node's own `close` destroys a connection whose response has *ended*, whether or not its bytes have left, so the response is ended only when the page has been written. A wait on `code` that is still open is interrupted.
- The `listen` span is around the server alone, since the end of a span over the whole step would hold `state`.

## Opening the browser

`Browser.open` runs `/usr/bin/open`, `xdg-open` or `%SystemRoot%\System32\rundll32.exe url.dll,FileProtocolHandler` with the URL as one argument, no shell and all three standard streams ignored. The URL is https, or http on a loopback host by the rule for issuers. It must also be plain as text: the URL parser drops white space and control characters that the helper would still get.

- Windows looks for a bare program name in the current directory before `PATH`, where a cloned repository may have put a `rundll32.exe`. So the path is absolute, and without a `SystemRoot` that starts with a drive nothing runs and it is `not_opened`. It is read, as `SystemRoot` or else `SYSTEMROOT` since a worker thread's copy of the environment minds the case, from the process's environment and not through `Config`, whose provider may read a project's file. `xdg-open` has no fixed place and comes from `PATH`; a relative entry there is the user's own setting.
- The helper's exit is watched for 3 seconds. Not started, a non-zero exit or a signal is `not_opened`; still running is opened.
- The child is unreferenced as soon as it has started, before its exit is known, and cannot be interrupted before that. The Node spawner ends a referenced child's process group when the scope closes, even after exit 0, and that group can hold the browser that `xdg-open` started.[^node-spawner] An unreferenced child is left alone. It is `detached` on every platform, which keeps it out of the terminal's Ctrl-C.
- It uses core's spawner directly. `Run.detachSettled` reports a child that fails at once and leaves one that is still running, which is what `Browser.open` needs, but `Browser.open` does not use it yet. Its error and span hold the arguments unless the URL is passed as a `Redacted`.[^commands-run]
- `rundll32` was not tried on a real Windows machine.
- Neither `BrowserError` nor the span holds the URL. The spawner's own error names the arguments, so it is not kept as a cause.

## The token store

`TokenStore` keeps one person's sign-in for one issuer, client id and `resource` (`null` where there is none). The file is named by the first 32 hex digits of the SHA-256 of those three as a JSON array, and `.json`. A lost or replaced record ends the sign-in, which is the reason for most of these rules. Why the keychain holds a key and not the tokens is [its own decision](../decisions/oauth-keychain-holds-a-key.md). The caller names the directory, for example with `AppDirs` of [`xdg`](xdg.md), on which this package does not depend.

**The file.** Version 1 has two forms: `protection: "file"` with the tokens in the clear, and `protection: "keychain"` with a nonce and the AES-256-GCM ciphertext. Its additional data is the JSON array of the version, the form and the file's name, so none of them can be changed. Each write takes a new nonce.

- It is written by `AtomicFile.write` with `mode: 0o600`, which gives the temporary file its mode before the first byte and syncs it before the rename.[^files-atomic] The store does not pass `syncDirectory`, which would sync the directory too, so a power failure right after a write can bring the old record back.
- `links: "replace"` keeps a planted link from redirecting the write: the new file takes the link's place. `confineTo` would add nothing, as no directory lies between the store's and the file, and it refuses every write on a file system without inode numbers.
- The store makes its directory with 0700 and its parents as usual, and leaves one that exists alone. It tightens its own file whenever it looks at it and finds it looser, as far as that is allowed. On Windows only the directory's own permissions protect the file.
- A file that is `malformed` or of a `newer_version` is never replaced by `write`. Only `clear` removes it.
- A file above 1 MiB is `malformed` and is not read. `write` ends as a defect for a record that would make one, before it replaces anything.
- The text is read through core's `FileSystem`, because `AtomicFile.readText` ends its span with the text.

**The key** is 32 random bytes as 64 hex digits, in one keychain item per file: the item's name is `effected-oauth-` and the same digest, its account a digest of the directory's real path. Without the account, two directories for two people would share a key, and signing one out would lock the other's file. A file moved to another directory is therefore `locked`. Where the real path cannot be read, `read` and `write` answer `io` and do not look under a guessed account; `clear` and `protection` use the directory as it was given.

- It reaches the programs on stdin alone. Every failure of `Run` is dropped whole, defects included, since it holds what the child wrote. A call has 30 seconds on the `Clock`, and one more second before `SIGKILL`.
- A lookup that finds nothing, fails or takes too long while there is an encrypted file is `locked`, for `read` and `write` alike. The file and the key stay. It can also be lost for good, which cannot be told apart, and then only `clear` helps.
- `read` takes no lock, so another process can clear or replace the file and its key while the keychain is asked. A failure to unlock therefore counts only when the file still has the same text. Otherwise the file is looked at again, three times in all, and then the answer is `busy`. Without this, a sign-in that had just been replaced would read as `malformed`, and a caller would delete the good one.
- Only a failed authentication is `malformed`. A cipher that cannot run is a defect.
- A new key is made only where no encrypted file is, and is read back before it is used. A key left without a file is used again. No key is kept in memory between calls.
- `layer` decides the form once, for a new file. `layerKeychain` encrypts a plain file at the next write. `layerFile` runs no keychain program, so an encrypted file is `locked` for it.
- `clear` removes the file and then the key, and does not fail for the key. Tokens can outlive it in a private `.effected-*.tmp` file left by a process that was killed in a write, and in the file behind a store path that is a link.
- `protection` for a new file looks for the item and stores nothing. It cannot promise that a new key will be kept.
- With `layerKeychain`, `signIn` asks for the keychain before it listens or opens anything, and fails as `keychain_unavailable` where there is none. It is one lookup, for a new file and for a plain one that would have to be encrypted, and none where the read has just opened an encrypted file. `layer` is not asked, because it signs in without a keychain too, and a locked one might ask the person for its password for nothing. That is why the check is a step of its own, known to `Session` alone, and not `protection`: that one asks for `layer` as well, and answers `file` for a plain file.

**The keychain programs**, as they answered on real systems. The scripted double in the tests follows this table.[^keychain-probe]

| macOS 27.3.1, `/usr/bin/security`, login keychain unlocked | Exit | Output |
| --- | --- | --- |
| `find-generic-password -s NAME -a ACCOUNT` with no item | 44 | stderr: could not be found |
| `security -i` with `add-generic-password -s "NAME" -a "ACCOUNT" -w "KEY"` on stdin | 0 | none |
| `find-generic-password -s NAME -a ACCOUNT -w` | 0 | the key and a newline |
| the same `add` again | 45 | already exists, and the first key stays |
| the same with `-U` (not used here) | 0 | the key is replaced |
| an unknown command on the stdin of `security -i` | 1 | so `-i` passes a failure on |
| `delete-generic-password -s NAME -a ACCOUNT` | 0, then 44 | the item is gone |

| Linux, libsecret-tools 0.21.7, gnome-keyring 48.0, `dbus-run-session` | Exit | Output |
| --- | --- | --- |
| any lookup without a D-Bus session | 1 | stderr: cannot autolaunch D-Bus |
| `secret-tool lookup service NAME account ACCOUNT` with no item | 1 | none |
| `secret-tool store --label=NAME service NAME account ACCOUNT`, the key on stdin | 0 | none |
| the lookup | 0 | the key, no newline |
| the same `store` again | 0 | the key is replaced |
| `secret-tool clear service NAME account ACCOUNT` | 0, then 1 | none |
| **the keyring is locked and has the item: lookup, or clear** | **1** | **none, as for a missing item** |
| `store` with no keyring that can prompt | 1 | stderr: object does not exist |

A locked macOS keychain, ssh and a sandbox were not tried. Only 44 on macOS, and 1 with nothing on stderr on Linux, are read as no item. Everything else is a keychain that cannot be reached.

On 2026-12-23 a person ran the built package on macOS with `TokenStore.layer`, an unlocked login keychain, `Browser.open` and a real issuer, each step in a new process.[^owner] `protection` was `keychain` and the sign-in was stored. A second process read it in 226 ms. Two processes that called `replaceToken`, then named `refused`, at once both got the same new token. The next process saw a sign-out. macOS showed no prompt at any point, so with that keychain `security` read in one process what it had stored in another without asking. That there was one refresh for both was inferred from equal expiry times, and not read from the issuer. A locked keychain, ssh, a sandbox, Linux, Windows and being offline with a real issuer were not tried this way.

**The lock** is `AtomicFile.withLock` on `<file>.lock`, for processes and fibers alike. `layerMemory` has one of its own: a wait for it ends as `busy` after the same 90 seconds, but it has no age, and nothing takes it from its holder. What the first three points below say is of the file layers alone. `read`, `write` and `clear` do not take it. What the effect under it answers goes around the lock's spans, which would otherwise end with it.

- It is stale at once when its holder's process is gone, and otherwise when it is 24 hours old or dated 24 hours ahead of the clock. Without a limit, a holder that crashed and whose process id is in use again, or whose host was renamed, would leave the store busy for good.
- The limit is long because the store does not refresh its lock (`withLock`'s `refreshEvery`) and a second use of a refresh token would end the sign-in: a laptop that sleeps in the middle of a refresh wakes with an old lock and a live holder. The longest holder that stays awake needs under 4 minutes: 65 seconds of refresh, and up to five keychain calls of 32 seconds each.
- The price: a holder suspended for longer than a day can lose the lock while it is alive, and is not told. So `pending` has an `id`, by which a holder that resumes sees whether the stored record is still its own. The store only keeps it.
- A wait ends as `busy` after 90 seconds. That is longer than a refresh with a keychain that answers, and shorter than one whose keychain calls run into their limits. The caller can ask again, and nothing is lost.

**The double.** `layerMemory` is the store for a test in which the store works. `TokenStore.makeTest` and `layerTest` are for one in which it fails: `read`, `write`, `clear` and `protection` die when they are run unless the test stubs them, as [the testing standards](../conventions/testing-standards.md#an-unstubbed-member-of-a-service-double-dies) ask. `withLock` is the exception and runs its effect, by the owner's decision.[^owner-with-lock] `Session` reads, refreshes and writes inside it, so a test of a failing `write` would otherwise have to restate it each time. It keeps nobody out. The double is for no issuer and no client id, so `Session.make` takes it with any client.

## The session

`Session` puts the client, the callback, the browser and the store together. The one thing it must never do is send a refresh token that the issuer has spent, since that ends the whole sign-in. `make` needs a `TokenStore` alone.

A store in a file and the client each carry their issuer, client id and `resource`, and `make` dies where they differ: the program would store the tokens of one sign-in as another's. It is a defect because it is a mistake in the program, and it names the fields and no value, since an issuer may hold a password. Both are compared by the values that name the store's file, so exactly the pairs that share a file pass, and an empty `resource` is not a missing one. `make` also dies where the client has no issuer mark that it can read, since `signIn` would then take a callback from any issuer. That is a mistake in the program as well: each client that `OAuthClient.make` answers is marked, whatever its options, and a spread keeps the mark. They are carried under a symbol, redacted, so the public types do not show them and a copy such as `{ ...store }` keeps them. The symbol is a registered one, so two installed copies of the package compare as well, and so are those of the check before a sign-in and of the issuer a callback must come from. What each carries is therefore a contract between versions: its key ends in a number that changes with the shape, and a value of another shape counts as none. Two copies that do not share one `effect` cannot open each other's identity, so nothing is compared there. Nor can they open the issuer, so `make` dies on such a client. The store and the client themselves are trusted: they come from the program, whose code runs in the same process, so a getter or proxy of theirs that throws is a defect, and `mark.ts` does not guard against one. `layerMemory`, `makeTest` and a caller's own store carry none and take any client.

**All installed copies of the package have to be of one version.** `Session` knows its client's errors by `_tag`, because a class of another copy is another class, and a copy of 0.3 has the tags `OAuthExpired` and `OAuthRequestFailed` where this one has `OAuthExpiredError` and `OAuthRequestFailedError`. Where the client is of one and the session of the other, no failure before the issuer's grant is recognized: such a refresh leaves `pending`, an offline one and an ended sign-in included, and the next call that needs a token ends as `in_doubt`, so the person signs in again. A failure after the grant, such as `validate`'s own, still clears the store. The client reports the grant through a `Context.Reference`, whose key 0.3.1 has as well, and `Session` looks at that before it looks at the error. That this holds across two copies was read from the source and not run. A mixed pair fails on the safe side, since no refresh token is sent twice unless `resendWithin` allows it, and there is no fallback for the old tags. The compiler refuses the pair, so only a cast or JavaScript gets there. `__test__/Session.copies.test.ts` pins the failures before the grant.

The type of a session holds what the client's `validate` fails with, and is the plain `Session.Session` over a client without one. `Session.Options` reads that type from `exchange` alone, since a wrapper or another copy brings a `refresh` with failures of its own, which the session's type leaves out. At run time such a failure is passed on.

`accessToken` and `replaceToken` need nothing more, and only `signIn` needs `SecureRandom` and `Digest`, and `ChildProcessSpawner` where the caller opens nothing itself.

The stored record is in one of these states. **Good** means that the access token has not ended by the clock and is not the one a caller reported as refused. Such a token is answered in every state, without the lock.

| Record | What a caller that needs another token does under the lock |
| --- | --- |
| none | `none`; the lock is not even taken |
| tokens, nothing pending | write `pending` with a new `id`, then send |
| tokens without a refresh token | the same, but the client sends nothing: cleared, `expired` |
| `pending`, not resent, within `resendWithin` | write it again with `resent` and a new `id`, then send |
| `pending`, any other | send nothing, `in_doubt`; the record stays until `signIn` or `signOut` |
| cannot be read | the store's error |

| What happens after `pending` is written | The record then | The call |
| --- | --- | --- |
| new tokens | the new tokens, nothing pending | the new token |
| new tokens from a wrapped client that did not call `save` | the same: the session stores the new tokens that `refresh` answered | the new token |
| a wrapped client answers the set that was sent, as a fallback, and did not call `save` | `pending` stays: the set may be spent | the old token |
| a wrapped client that did not call `save` fails after the client's answer | cleared; the new tokens are lost and not revoked | its own failure |
| `not_sent` | what was there before, an earlier `pending` included | `OAuthRequestFailedError` |
| `refused`, 4xx, with an OAuth code other than `invalid_grant` | what was there before; after a second request `pending` stays | `OAuthRequestFailedError` |
| `invalid_grant`, 4xx | cleared | `expired` |
| any other failure of the request, one that a wrapped client gives with another `operation` than `refresh` included | `pending` stays | `OAuthRequestFailedError` |
| `validate` fails, dies or takes too long | cleared | its own failure |
| the record is no longer this refresh's | left alone; where the store is empty, new tokens are revoked | the stored token if it is good, else `none` or `busy` |
| the write or clear above fails | `pending` stays, and what was due is owed | `TokenStoreError` for new tokens, else the refresh's own failure |
| the lock may be lost, after the write of `pending` or before the end is stored | `pending` stays; nothing is sent in the first case, and the end is owed in the second | starts over once, then `busy`; after the first case that finds `in_doubt` |
| `resendWithin` has ended by then | `pending` stays, nothing is sent | `in_doubt` |

| A crash | Leaves |
| --- | --- |
| before `pending` is written, or in its write | the old record or the pending one, whole either way |
| after it, before the request, during it, or before the end is stored | `pending`: in doubt, although the token may be good |
| after the end is stored | that end |
| in `signIn`, before the write | the old record; tokens already exchanged are lost and not revoked |
| in `signOut`, after the clear | nothing stored; the sign-in may live on at the issuer |

- A wrapped client that falls back answers the set it was given and never an earlier one. The session takes any other set for a new one, and would store and later send a refresh token that is already spent. It cannot tell the two apart.
- An earlier request stays in doubt whatever becomes of the second one. So `not_sent` puts the first `pending` back instead of removing it, and a refusal of the second request removes nothing.
- An error alone cannot say how far a refresh came, since `validate` may fail with an `OAuthRequestFailedError` of another client, `not_sent` included. The client says through an internal reference that the grant was answered. The same reference says that there is no revocation endpoint, which is `not_sent` as well and no failure of `signOut`.
- From the write of `pending` until the record is settled nothing can be interrupted. The waits for the lock can.
- What a failed write or clear left to do is **owed**: it is kept in memory with the refresh's `id`, and the next call does it first, under the lock, where the stored `pending` still has that `id`. A session remembers this and the tokens it could not revoke, and nothing else. Another process sees `pending` meanwhile and sends nothing. A process that ends with new tokens owed has lost the sign-in, so that call fails although the tokens are good.
- `pending` hides no good token: a refresh that began because one API refused a token leaves it usable for the others until it ends.
- **One rule** holds for every write and clear under the lock. It is made only where the clock is less than 23 hours, on or back, from the time the lock was asked for and from the time it was taken, and where the read it rests on is fresh: the clock is not behind the time it was made. The lock is another program's to take once it is 24 hours old or dated 24 hours ahead, so within 23 hours it is certainly held still, and nobody else can have changed what was read. A read that is not fresh is made again in place. A lock that may be lost is given back and the call starts over once, with the change owed, and says `busy` the second time. So what is owed is settled under a lock that is held.

| Write or clear | Rests on |
| --- | --- |
| `pending` | the read of the record that is refreshed |
| the end of a refresh: new tokens, what was there before, or a clear; at once, or later when owed | a read of its own, which must still show this refresh's `id`, or the set that was signed out of |
| the clear of `signOut` | the read of the tokens it revokes; nothing is cleared or revoked before it starts over |
| the write of `signIn` | no read: the later write stays, whatever it replaces. Only the time counts. After the second time the tokens are revoked |

- The request rests on the write of `pending`, so the time is looked at once more between the two. Where the lock may be lost, another program may have spent the token, and the late write hides its record behind this refresh's own `id`. `pending` then stays, which costs a sign-in and sends nothing.
- What remains is a stop inside the store's own write or clear, or in the few instructions between the look at the clock and what follows it: a holder that sleeps there past the lock's 24 hours still puts its record over a newer one. A clock that is set by 24 hours or more, on or back, inside a write or clear counts like that sleep. A sleep of over a day under the lock is not seen either where the clock is set back during it so far that less than 23 hours show: for a sleep of 24.5 hours, a little over 1.5 hours are enough.
- A clock that steps once at any read, write or clear of a refresh, of an offline refresh or of a sign-out costs nothing, also where a second program waits for the lock or takes it over: the next program gets a token or `none`, even where this one ends right after the call. The exception is a sleep of over 24 hours inside a write or clear, as above. No token is sent twice then either. A program that ends within a refresh leaves `pending`, whatever the clock does.
- A failed clear of `signOut` is owed as well, for the set of tokens that was stored, both of them compared: an issuer may answer an access token again. The session answers no token of that set, and the next call clears it first. A set that somebody stored since drops it, and another program's refresh is such a set. A store that can neither be read nor cleared leaves nothing owed unless something was.
- The tokens that a `signOut` could not revoke are kept for the next one, also where the store is empty by then. They are the newest set, which may never have been stored. Another sign-in that is stored by then, or stored by `signIn` here, has replaced them. New tokens that are owed and find the store empty are revoked at once, since somebody signed out, and kept for the next `signOut` as well, because that revocation may fail. In one case the new tokens of a refresh are never revoked: it sleeps for over a day, and a `signOut` of the same session fails to clear the store meanwhile. What the sign-out owes stays, and the new tokens are dropped.
- `answerStored` does not start over. A store whose reads do not show its writes would make a loop of it, with a request in each turn.
- `signIn` reads the store first, and with `layerKeychain` looks for the keychain, waits for the person without the lock, and writes under it. It revokes what it could not store within 5 seconds. Of two at once the later write stays. The replaced one is not revoked. An interrupt after the issuer acted on the exchange, and before its answer arrived, revokes nothing, since nobody here has the tokens.
- `signOut` clears before it revokes, so that a revocation that hangs or is interrupted leaves nobody signed in here. A failed clear is reported before a failed read, and that before a failed revocation.

## The testing entry point

`TestAuthServer.make` answers a server with its state in memory and an `HttpClient` layer that reaches nothing else, so a test runs the real `OAuthClient`, metadata read included. `make` is no Effect and the layer needs nothing: the challenge is computed over WebCrypto, which every runtime of the package has, and not by `Pkce`, whose faults it would otherwise repeat.

- It is as strict as an issuer may be. A code is bound to its client, `redirect_uri` and challenge and is good once. A second use of a code, or of a rotated refresh token, ends the sign-in with every token of it, as RFC 6749 advises for codes.[^rfc-6749] With `grace`, one second use of a refresh token within that time is answered with tokens of its own, and those of the first use stay good.
- A request is one `POST` of one form with no query and no field twice, that names the code or token it is about, and a verifier has the length and characters of RFC 7636.[^rfc-7636] Anything else is `invalid_request`.
- `requests` holds every request to the token and revocation endpoints, matched by origin and path, so a token that reached them in another shape is seen too. One that names no known grant is `unknown`. Query fields are among the form's, a repeated field is the list of its values, and `unreadable` is the text of a body that is no form, or the kind of one that is neither text nor bytes.
- `signInEnded` says only that the server ended a sign-in for a second use. A revocation is the client's own doing and does not count, so a test that signs out can still assert `false`. It stays `false` too where a token was sent twice and the first use spent nothing, as after `hang` or `refuse`; there `requests` is the proof.
- A request is acted on in one synchronous step after everything that is awaited, so of two fibers with one token exactly one is first. The request is uninterruptible from its arrival, but for the wait of `hang`: a real issuer acts on what arrived, and a client that is interrupted and sends its code again must fail here as it does there.
- `next` queues what happens to later requests to those endpoints, one each, and never touches a metadata read. Only `drop_answer` acts on the request. `offline` fails with a `TransportError` for the very request object, with a refused `connect` as its cause, which is what `not_sent` asks for, and does not record the request.
- `refuse` is 401 `invalid_client`: a code that the client reads neither as an ended sign-in nor, on a revocation, as a token already gone.
- `issuer` and `endpoints` are held to the client's own rule for them, and `make` throws where one fails it. Without a given `revocation` neither the server nor its metadata has one. `token` and `revocation` at one address are refused, also where only a query differs, because a request is matched by origin and path and could be for either. `authorization` may equal one of them. A query of `token` or `revocation` must come with each request; that of `authorization` is not checked.
- `issuerInCallback` has `authorize` answer `iss` and the metadata announce it, by default as the given `endpoints` say and otherwise not. A default of yes would refuse the callback of every test that builds it from `code` and `state` alone.
- `accessToken` makes the text of each access token from what was consented to, the time and `count`, the number of the grant over every sign-in. The number is used up only by a grant that is made. The server keeps none of them and finds a sign-in by its refresh tokens alone, so a repeated text means nothing to it. A real issuer may end the sign-in when an access token is revoked. The text is made before anything is spent, so where `accessToken` throws or answers an empty text the request dies and its code or refresh token is still good.
- Its codes and tokens are counted, not random, unless `accessToken` makes the latter, and `requests` shows them in the clear.

What it leaves out is listed in its TSDoc: registration, client secrets, `resource` and `scope` on a token request, which are recorded and not looked at, an API that checks access tokens, and any age of codes and refresh tokens.

## Observability

`effected.oauth.OAuthClient.make`, `.exchange`, `.refresh` and `.revoke`, and `effected.oauth.OAuthMetadata.discover`, are spans at the default level. `make` opens the last one when it reads the metadata. The four that send carry `server.address` and `http.response.status_code`. `effected.oauth.LoopbackCallback.listen` and `.code`, `effected.oauth.Browser.open` and `effected.oauth.TokenStore.read`, `.write`, `.clear`, `.withLock` and `.protection`, and `effected.oauth.Session.signIn`, `.accessToken`, `.refused` and `.signOut`, carry no attribute. `.refused` is the span of `replaceToken`. The package has no metric of its own. `commands` counts the keychain programs, and the browser's helper is among the [uncounted subprocess paths](../limitations/uncounted-subprocess-paths.md).

[^issue-1792]: <https://github.com/spencerbeggs/effected/issues/1792>
[^owner]: conversation with the repository owner
[^owner-with-lock]: conversation with the repository owner, 2027-01-02: an unstubbed `withLock` of `TokenStore.makeTest` runs its effect
[^core-http-client]: `.repos/effect/packages/effect/src/http/HttpClient.ts` — `make`, `endSpanWithStatusError`, `withScope`
[^http-tracing]: `packages/http/src/HttpTracing.ts` — `HttpTracing.withoutPropagation`
[^rfc-6749]: <https://www.rfc-editor.org/rfc/rfc6749> — section 4.1.2
[^rfc-9113]: <https://www.rfc-editor.org/rfc/rfc9113> — section 8.7
[^rfc-9207]: <https://www.rfc-editor.org/rfc/rfc9207> — sections 2.3, 2.4 and 3
[^rfc-8707]: <https://www.rfc-editor.org/rfc/rfc8707> — section 2.2
[^rfc-7636]: <https://www.rfc-editor.org/rfc/rfc7636> — section 4.1
[^rfc-8414]: <https://www.rfc-editor.org/rfc/rfc8414> — sections 3.1 to 3.3
[^oidc-discovery]: <https://openid.net/specs/openid-connect-discovery-1_0.html> — sections 4.1 and 4.3
[^rfc-8252]: <https://www.rfc-editor.org/rfc/rfc8252> — section 7.3
[^node-spawner]: `@effect/platform-node-shared` 4.2.1, `src/NodeChildProcessSpawner.ts` — `releaseProcess`, `unref`
[^keychain-probe]: conversation with the repository owner
[^files-atomic]: `packages/files/src/AtomicFile.ts` — `write`, `withLock`
[^commands-run]: `packages/commands/src/Run.ts` — `detach`, `detachSettled`
