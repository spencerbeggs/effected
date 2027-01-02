# @effected/oauth

Signs a person in from a program that acts for them and cannot keep a secret (a CLI, a local MCP server, a browser app): the authorization-code flow with PKCE, refresh, revocation, and one stored sign-in that several processes share. `effect` is the only peer. The root and `./testing` have no `node:` import and run on Cloudflare Workers.

**Not this package:** verifying a token on a server is [`@effected/jwt`](jwt.md). A GitHub App's user flow with a client secret is `GitHubUserAuth` in [`@effected/github`](github.md). There is no device flow and no client-credentials grant.

## Import

```ts
import { OAuthClient, OAuthMetadata, Pkce, TokenSet } from "@effected/oauth";
import { Browser, LoopbackCallback, Session, TokenStore } from "@effected/oauth/node";
import { TestAuthServer } from "@effected/oauth/testing";
```

Each name is a namespace. `yield* TokenStore.TokenStore` is the service, `TokenSet.TokenSet` the schema class, and `OAuthClient.OAuthClient` and `Session.Session` are types. A module of the root is a subpath too (`import * as OAuthClient from "@effected/oauth/OAuthClient"`): an esbuild consumer imports that to drop the members it does not use. The modules of `./node` and `./testing` have no subpath.

**Platform**: `OAuthClient.make` and `OAuthMetadata.discover` need `HttpClient` (`FetchHttpClient.layer`). `Pkce`, `Session.signIn` and `LoopbackCallback.listen` need `SecureRandom`, and the first two `Digest` as well. `TokenStore`'s file layers need `FileSystem`, `Path` and `Digest`; `layer` and `layerKeychain` need `Aead`, `SecureRandom` and `ChildProcessSpawner` too. `NodeServices.layer` has no crypto service: add core's `layerWebCrypto` layers.

## Which part to use

- **A CLI or MCP server on Node: `Session`.** It puts the client, the callback, the browser and the store together, and refreshes under a lock. Do not write that yourself from the parts.
- **A Worker or a browser: `Pkce` and `OAuthClient`**, with a callback and a store of your own.

## `./node`

- **`Session.make({ client, resendWithin? })`** → `Effect<Session.Session<E>, never, TokenStore.TokenStore>`, with `E` what the client's `validate` fails with. Make one for the program and share it. It dies where a file store and the client differ in `issuer`, `clientId` or `resource`, and names the fields: spread one constant into both. A copy such as `{ ...store, write }` is still checked, so build a store of your own member by member.
  - **`accessToken`** answers a good token, refreshed first where it has ended. Ask for it before each request, and never keep it.
  - **`replaceToken(token)`** is for a 401: it answers another token, refreshing only when the stored one is still the refused one. Call it once per request, and give up when the new token is refused too.
  - **`signIn({ open?, timeout?, port? })`** opens the issuer's page and waits for the callback, 5 minutes by default. With `open` you show the URL yourself, and it has no error channel. Without it `Browser.open` is used, and its `BrowserError` ends the sign-in. With `layerKeychain` and no keychain it fails as `keychain_unavailable` before anything is opened.
  - **`signOut`** clears the store and then revokes. It succeeds where nobody is signed in.
  - **`resendWithin`** is only for an issuer that documents a grace period for a second use of a refresh token.
  - **A client may be wrapped as `{ ...client, refresh }`**: read [Wrap a client](#wrap-a-client) first. `Session.make` dies on a client rebuilt member by member.
- **`TokenStore`** keeps one sign-in for one `issuer`, `clientId` and `resource` in `directory`. `layer` encrypts a new file with a key in the system keychain where there is one, and makes a plain one (mode 0600) elsewhere. Later writes keep the form of the file they find. `layerKeychain` refuses instead of falling back, and encrypts a plain file at the next write. `layerFile` runs no keychain program, and `layerMemory` is for tests. `store.protection` says which it is, for a warning to the person. Bind the layer to a `const`, and use the same one in every program that shares the sign-in.
- **`LoopbackCallback.listen({ port?, path?, timeout?, page?, issuer? })`** (scoped) → `{ redirectUri, state, code }` on `127.0.0.1`. Call it as `listen({ issuer: Option.getOrThrow(OAuthClient.callbackIssuer(client)) })`. Without the key `issuer` no callback's issuer is checked. With anything else in it, `undefined` from `Option.getOrUndefined` included, `listen` dies. `signIn` passes it for you. **`Browser.open(url)`** opens https, or http on a loopback host, without a shell.

```ts
import { OAuthClient, type OAuthMetadata } from "@effected/oauth";
import { Browser, type LoopbackCallback, Session, TokenStore } from "@effected/oauth/node";
import { AppDirs, Xdg } from "@effected/xdg";
import { Console, Effect, Layer, type Redacted } from "effect";
import { Aead, Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient, type HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

// One constant for the store and the client. `resource` only where the issuer knows one.
const identity = {
  issuer: "https://issuer.example.com",
  clientId: "example-client",
  resource: "https://api.example.com",
};

const Crypto = Layer.mergeAll(
  Digest.layerWebCrypto,
  Aead.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto)),
);
const Directories = AppDirs.layer({ namespace: "example", native: true, fallbackDir: ".local/share/example" }).pipe(
  Layer.provide(Xdg.layer),
);
const Store = Layer.unwrap(
  Effect.map(AppDirs, ({ dirs }) => TokenStore.layer({ ...identity, directory: dirs.data })),
).pipe(Layer.provide(Directories));

// Annotated, because a package that emits declarations cannot name the inferred type here.
export const signIn: Effect.Effect<
  Redacted.Redacted<string>,
  | LoopbackCallback.CallbackError
  | OAuthClient.OAuthRequestFailedError
  | OAuthMetadata.OAuthMetadataError
  | Session.SignInRequiredError
  | TokenStore.TokenStoreError,
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | HttpClient.HttpClient
  | SecureRandom.SecureRandom
  | TokenStore.TokenStore
> = Effect.gen(function* () {
  const client = yield* OAuthClient.make({ ...identity, scopes: ["profile", "offline_access"] });
  const session = yield* Session.make({ client });
  yield* session.signIn({
    open: (url) =>
      Console.error(`Sign in at ${url}`).pipe(
        Effect.andThen(Browser.open(url)),
        Effect.catchTag("BrowserError", () => Effect.void),
      ),
  });
  return yield* session.accessToken;
});

// Provide `NodeServices.layer` beneath it at the edge.
export const Live = Store.pipe(Layer.provideMerge(Layer.merge(Crypto, FetchHttpClient.layer)));
```

### Wrap a client

Spread the client, and write out both forms of `refresh`:

```ts
import { OAuthClient, type TokenSet } from "@effected/oauth";
import { Effect } from "effect";

type Save<E, R> = (next: TokenSet.TokenSet) => Effect.Effect<void, E, R>;
// Where the client has a `validate`, add its error here, and write
// `OAuthClient.OAuthClient<ThatError>` for both types of `logged`.
type Failure = OAuthClient.OAuthExpiredError | OAuthClient.OAuthRequestFailedError;

const logged = (client: OAuthClient.OAuthClient): OAuthClient.OAuthClient => {
  function refresh(options: {
    readonly tokens: TokenSet.TokenSet;
    readonly save?: undefined;
  }): Effect.Effect<TokenSet.TokenSet, Failure>;
  function refresh<E, R>(options: {
    readonly tokens: TokenSet.TokenSet;
    readonly save: Save<E, R>;
  }): Effect.Effect<TokenSet.TokenSet, Failure | OAuthClient.OAuthSaveFailedError<E>, R>;
  function refresh<E, R>({
    tokens,
    save,
  }: {
    readonly tokens: TokenSet.TokenSet;
    readonly save?: Save<E, R> | undefined;
  }): Effect.Effect<TokenSet.TokenSet, Failure | OAuthClient.OAuthSaveFailedError<E>, R> {
    return (save === undefined ? client.refresh({ tokens }) : client.refresh({ tokens, save })).pipe(
      Effect.tapError((error) => Effect.logWarning(error.message)),
    );
  }
  return { ...client, refresh };
};
```

- **Never cast the function to `typeof client.refresh`.** The cast hides a service that the wrapper needs, an error of its own and an answer it lost. Each of these then compiles, and can cost the person the sign-in.
- **Pass `save` on.** Where it was not called, the session stores the tokens that `refresh` answers, and a failure between the client's answer and the wrapper's loses them.
- **Let a failure through where you can.** A wrapper that falls back answers the set it was given, never an earlier one: the session would store that one as new and send a spent refresh token. After a fallback the refresh stays pending, offline too, and the next call that needs one says `in_doubt`, unless `resendWithin` allows one more try.
- **Where the token was not sent, fail as `OAuthRequestFailedError` with the operation `refresh` and the reason `not_sent`.** With another operation the refresh stays pending.

### Exports in a package that emits declarations

**Error TS2883 on an export built on `Session.make` or `signIn`** means that its inferred type needs a module of `./node` that the file does not import. It happens only where declarations are emitted. Fix it in one of these ways, the first where you can:

1. Import the entry as one namespace, `import * as OAuthNode from "@effected/oauth/node"`, and write `OAuthNode.Session.make({ client })`. No annotation is needed.
2. Annotate the export, as `signIn` above. One that answers the session is `Effect.Effect<Session.Session, OAuthMetadata.OAuthMetadataError, HttpClient.HttpClient | TokenStore.TokenStore>`, and `Session.Session<E>` where `validate` fails with `E`. An export that calls `signIn()` without `open` adds `Browser.BrowserError`.
3. In a file that derives from an annotated export, take the types from it: `Effect.Error<typeof signIn>` and `Effect.Services<typeof signIn>`.

## The root

- **`OAuthClient.make({ issuer, clientId, clientSecret?, scopes, resource?, endpoints?, validate?, timeout? })`**. Without `endpoints` it reads the issuer's metadata, each time it is made, and may fail with every `OAuthMetadataError`. With them it sends nothing and fails only as `insecure`. The `issuer` must be exactly what the issuer calls itself, a slash at the end included. `resource` goes with the authorize URL, the exchange and each refresh.
  - `authorizeUrl({ challenge, state, redirectUri })`, `exchange({ code, verifier, redirectUri })`, `refresh({ tokens, save? })`, `revoke({ tokens })`.
  - `validate(tokens)` refuses a token set, such as the wrong account's: the tokens are revoked and the caller gets your error.
  - Each request may take `timeout`, 30 seconds by default.
  - `OAuthClient.callbackIssuer(client)` → `Option` of `{ issuer, issuerRequired }`, for a callback you receive yourself: refuse an `iss` that differs or comes twice, and a missing one where `issuerRequired`. It is `none` for a client rebuilt member by member.
  - `OAuthClient.isRefreshTokenUnspent(error)` → whether the refresh token of a failed `refresh` may be sent again, for a program that calls `refresh` without a `Session`. It is `true` for `not_sent`, and for `refused` with a `status` from 400 to 499 and a `code` other than `invalid_grant`. It is `false` for anything else, an error of `exchange` or `revoke` included. It judges the error alone: it cannot see an earlier refresh with the same token that got no answer, a retry inside the `HttpClient`, or that `validate` failed with such an error of another client.
- **`OAuthMetadata.discover(issuer)`** reads the endpoints alone: RFC 8414's address first, and OpenID Connect Discovery's after a 404. Keep the answer to spare later runs the request.
- **`Pkce.make`** → `{ verifier, challenge }`, `Pkce.challengeOf(verifier)`, and `Pkce.makeState` for the `state`. `make` and `makeState` are effects, not functions.
- **`TokenSet.TokenSet`** has `accessToken`, `refreshToken?`, `expiresAt?` and `scope?`, the tokens `Redacted`. `TokenSet.isExpired(tokens, now, skew?)`. Encoding the class to JSON fails on purpose. `TokenSet.FromStored` is the codec that writes the secrets, for a store, and `TokenSet.Stored` the type of what it writes.

## Errors

The names are each error's `_tag`. The classes are `OAuthClient.OAuthExpiredError`, `OAuthClient.OAuthRequestFailedError`, `OAuthClient.OAuthSaveFailedError` and `OAuthMetadata.OAuthMetadataError` on the root, and `Session.SignInRequiredError`, `TokenStore.TokenStoreError`, `LoopbackCallback.CallbackError` and `Browser.BrowserError` in `./node`.

| Error | `reason` | What it means |
| --- | --- | --- |
| `SignInRequiredError` | `none`, `expired`, `in_doubt` | the person signs in again |
| `OAuthRequestFailedError` | `not_sent` | the connection never opened; a refresh token may be sent again |
| | `refused` | with a `status` from 400 to 499 and a `code` other than `invalid_grant` it may be sent again, otherwise not |
| | `no_answer`, `unreadable_answer` | take the refresh token as spent |
| | `not_validated` | `validate` did not end in time. The new tokens are revoked, as far as the issuer can be reached and has a revocation endpoint. After a refresh the old refresh token is spent too, a `Session` has cleared the store, and its next call says `none`. After an exchange, as in `signIn`, an earlier stored sign-in stays |
| `OAuthExpiredError` | | the issuer ended the sign-in, or there is no refresh token |
| `OAuthSaveFailedError` | | the refresh worked and `save` failed; `tokens` holds the new set, so save it |
| `TokenStoreError` | `busy`, `io` | try again |
| | `locked` | the key cannot be read here (ssh, a sandbox, a locked keychain); do not start a new sign-in by yourself |
| | `malformed`, `newer_version` | only `clear` or `signOut` removes the file |
| | `keychain_unavailable` | `layerKeychain` found none |
| `CallbackError` | `port_taken`, `refused`, `timeout` | no authorization code came. After a refusal its `code` is the issuer's error code, such as `access_denied` |
| | `issuer_mismatch` | the callback names another issuer than the client's, or none where one is required. Its authorization code was not sent. Check the `issuer` for a slash at its end |
| `BrowserError` | `unsupported_url`, `not_opened` | print the URL |
| `OAuthMetadataError` | `unreachable`, `refused`, `malformed`, `issuer_mismatch`, `insecure`, `no_s256` | the endpoints are not known or not safe |

## Gotchas

- **Never give it a client with a `retry` or with `followRedirects`.** A `retry` below `transform` or `timeout` sends a refresh token twice, and an issuer that rotates them ends the sign-in. A `retry` directly on the client turns `not_sent` into `no_answer`, so an offline laptop loses its sign-in. `followRedirects` sends the form wherever an answer points. `filterStatusOk` is harmless as the last step, and hides an ended sign-in with a `retry` or a step that replaces its error on top.
- **The directory is yours to choose, and it decides who shares the sign-in.** With `XDG_DATA_HOME` set in a terminal and not for an MCP server that an editor starts, `AppDirs` answers two directories and the person signs in twice. On Linux without that variable `AppDirs` answers `~/.<namespace>`, unless `fallbackDir` is set.
- **An encrypted file cannot be moved.** Its key belongs to the directory, so elsewhere it is `locked`.
- **`TokenStore.layer` never encrypts a plain file that is there.** Someone who first signed in where the keychain did not work keeps a plain file where it does, after a new `signIn` too. `signOut` and then `signIn` makes a new file, and `layerKeychain` encrypts the old one at its next write.
- **The keychain protects a copy of the encrypted file alone.** A copy that also has the keychain, such as a backup of the home directory, is only as safe as the keychain's own password. It does not stop another program of the same person. Windows has no keychain here.
- **Pass `endpoints` where `signOut` must work offline.** Without them `OAuthClient.make` fails first, and the sign-in stays stored. With them `signOut` clears the store, and then fails with `OAuthRequestFailedError` because it could not revoke.
- **An MCP server prints nothing on stdout.** On `SignInRequiredError` it answers that the person must sign in with the CLI, and does not open a browser by itself.
- **A program with several issuers is exposed to a mix-up where one sends no `iss`** (RFC 9207) and does not announce it: a bad issuer can then get an honest one's code. With `endpoints` of your own, set `issuerInCallback: true` where the issuer's metadata has `authorization_response_iss_parameter_supported`.
- **Many issuers give a refresh token only for the scope `offline_access`.** Without one the sign-in ends with the access token.
- **When you call `refresh` yourself**, let one caller refresh at a time, pass `save`, and give `save` a time limit. After a failure, send that token again only where `OAuthClient.isRefreshTokenUnspent(error)` is `true` and no earlier refresh with it is in doubt.
- A `Session`'s refresh cannot be interrupted, and takes about a minute at most with the defaults.

## Testing

`TestAuthServer.make({ issuer?, endpoints?, issuerInCallback?, accessToken?, grace?, expiresIn? })` → `{ issuer, layer, authorize, requests, next, signInEnded }`: an issuer in memory that rotates refresh tokens and ends the sign-in on a second use. `issuer` and `endpoints` are for a client that is given its own, and the metadata names the same ones. `accessToken(grant)` makes the text of each access token, such as a JWT-shaped one whose claims `validate` reads: `grant` has `operation`, `clientId`, `scope?`, `resource?`, `expiresIn` (seconds), `issuedAt` (milliseconds) and `count` (from 1, over every sign-in). Provide `server.layer` to `OAuthClient.make`, so that the real client runs. `authorize(url)` consents and answers `{ code, state }`, and `iss` too with `issuerInCallback`, which the metadata then announces. `next("offline")`, `"hang"`, `"html"`, `"refuse"`, `"drop_answer"` or `{ status, body }` sets what happens to one request. Count `requests` to prove that a token was sent once; `signInEnded` alone does not.

Give `Session` `TokenStore.layerMemory` where the store only has to work, or where two callers meet at its lock. For a locked keychain or a failing write, use `TokenStore.layerTest({ read: Effect.fail(TokenStore.TokenStoreError.make({ reason: "locked", message: "…" })) })`, or `TokenStore.makeTest` for the bare value. `read`, `write`, `clear` and `protection` die when they run without a stub, and `withLock` without one runs its effect and keeps nobody out.

Never let a test use `TokenStore.layer` or `layerKeychain` with a real spawner: they write to the real keychain.
