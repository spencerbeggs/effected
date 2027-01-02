# @effected/oauth

[![npm](https://img.shields.io/npm/v/@effected%2Foauth?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/oauth)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)

OAuth sign-in for a program that acts for a person, such as a CLI or a local MCP server, on Effect v4: the authorization-code flow with PKCE and no client secret, refresh, revocation, and one stored sign-in that several processes share. The root runs anywhere WebCrypto does, Cloudflare Workers and browsers included. `@effected/oauth/node` adds what a sign-in needs of a machine.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on
> stable Effect v4 and still in `0.x` development. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/oauth

Many issuers accept a refresh token once, and read a second use as theft: they end the whole sign-in. A dropped connection, a retrying HTTP client, or a CLI and an MCP server that refresh at the same moment is enough to sign a person out. This package is built around that rule:

- **A token request is sent once.** It has none of your client's request steps, follows no redirect and has a time limit. A failure says how far the request came, so a caller knows whether the token may be used again.
- **One process refreshes at a time.** `Session` holds a lock while it refreshes, and the others use the token it saved. A program that crashes in the middle leaves a mark, and nobody sends that token again.
- **Being offline costs nothing.** Where the connection was certainly never opened, the sign-in stays as it was.
- **Secrets stay secret.** No token, code or verifier is in an error, a log, a span or a process argument, and the stored file is private to the person.

To verify a token on a server, use [`@effected/jwt`](https://www.npmjs.com/package/@effected/jwt). This package never looks inside one.

## Install

```bash
npm install @effected/oauth effect
```

```bash
pnpm add @effected/oauth effect
```

`effect` v4 is the only peer. `./node` requires Node.js >=24.11.0 and a platform layer, such as `NodeServices.layer` from `@effect/platform-node`. All `@effected/*` packages are ESM-only.

| Entry point | What it has |
| --- | --- |
| `@effected/oauth` | `OAuthClient`, `OAuthMetadata`, `Pkce`, `TokenSet` |
| `@effected/oauth/node` | `Session`, `TokenStore`, `LoopbackCallback`, `Browser` |
| `@effected/oauth/testing` | `TestAuthServer`, an authorization server in memory |

Each name is a namespace, and what belongs to it is inside: `yield* TokenStore.TokenStore` is the service, `TokenStore.layer` a layer for it, `TokenSet.TokenSet` the schema class, `Session.SignInRequiredError` an error and `OAuthClient.OAuthClient` the type of a client. An error's `_tag` is its class name alone, such as `"SignInRequiredError"`.

A module of the root is also a subpath, `import * as OAuthClient from "@effected/oauth/OAuthClient"`. Under esbuild, import that one to drop the members you do not use. The modules of `./node` and `./testing` have no subpath of their own.

## Sign in from a CLI

A whole program with `login`, `logout` and `whoami`. It also uses `@effect/platform-node` and [`@effected/xdg`](https://www.npmjs.com/package/@effected/xdg), which you install beside this package.

```ts
#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { OAuthClient } from "@effected/oauth";
import { Browser, Session, TokenStore } from "@effected/oauth/node";
import { AppDirs, Xdg } from "@effected/xdg";
import type { Redacted } from "effect";
import { Console, Effect, Layer } from "effect";
import { Command } from "effect/cli";
import { Aead, Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

// Which sign-in this is. The store and the client both get this one constant.
const identity = {
  issuer: "https://issuer.example.com",
  clientId: "example-client",
  // The API the tokens are for. Leave it out where the issuer knows none.
  resource: "https://api.example.com",
};
// `OAuthMetadata.discover` reads these from the issuer's metadata.
const endpoints = {
  authorization: `${identity.issuer}/authorize`,
  token: `${identity.issuer}/token`,
  revocation: `${identity.issuer}/revoke`,
};

const Crypto = Layer.mergeAll(
  Digest.layerWebCrypto,
  Aead.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto)),
);

const Directories = AppDirs.layer({
  namespace: "example",
  native: true,
  fallbackDir: ".local/share/example",
}).pipe(Layer.provide(Xdg.layer));

const Store = Layer.unwrap(
  Effect.map(AppDirs, ({ dirs }) => TokenStore.layer({ ...identity, directory: dirs.data })),
).pipe(Layer.provide(Directories));

const openSession = Effect.gen(function* () {
  const client = yield* OAuthClient.make({
    ...identity,
    endpoints,
    // Many issuers give a refresh token only for `offline_access`.
    scopes: ["profile", "offline_access"],
  });
  return yield* Session.make({ client });
});

const login = Command.make("login", {}, () =>
  Effect.gen(function* () {
    const session = yield* openSession;
    yield* session.signIn({
      open: (url) =>
        Console.error(`Sign in at ${url}`).pipe(
          Effect.andThen(Browser.open(url)),
          // The person has the address, so a browser that does not open is no failure.
          Effect.catchTag("BrowserError", () => Effect.void),
        ),
    });
    const store = yield* TokenStore.TokenStore;
    if ((yield* store.protection) === "file") {
      yield* Console.error("The sign-in is in a private file that is not encrypted.");
    }
    yield* Console.log("Signed in.");
  }),
);

const logout = Command.make("logout", {}, () =>
  Effect.gen(function* () {
    const session = yield* openSession;
    yield* session.signOut;
    yield* Console.log("Signed out.");
  }),
);

const profile = (token: Redacted.Redacted<string>) =>
  HttpClient.execute(
    HttpClientRequest.get("https://api.example.com/profile").pipe(HttpClientRequest.bearerToken(token)),
  );

const whoami = Command.make("whoami", {}, () =>
  Effect.gen(function* () {
    const session = yield* openSession;
    const token = yield* session.accessToken;
    const first = yield* profile(token);
    // The clock cannot know that a token was revoked. Ask for another one, once.
    const response = first.status === 401 ? yield* profile(yield* session.replaceToken(token)) : first;
    yield* Console.log(yield* (yield* HttpClientResponse.filterStatusOk(response)).text);
  }).pipe(
    Effect.catchTag("SignInRequiredError", ({ message }) => Effect.fail(new Error(`${message} (run "example login")`))),
  ),
);

const Live = Store.pipe(Layer.provideMerge(Layer.mergeAll(Crypto, FetchHttpClient.layer, NodeServices.layer)));

Command.make("example").pipe(
  Command.withSubcommands([login, logout, whoami]),
  Command.run({ version: "1.0.0" }),
  Effect.provide(Live),
  NodeRuntime.runMain,
);
```

The issuer must accept `http://127.0.0.1/callback` as a redirect address with any port, as [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252#section-7.3) asks. Pass `port` to `signIn` for one that wants a fixed port.

A local MCP server uses the same `Store` and `openSession`, and asks for `session.accessToken` before each request. Its stdout is the protocol, so it prints nothing there. On `SignInRequiredError` it answers that the person must run `example login`.

Without `endpoints`, `OAuthClient.make` reads the issuer's metadata each time. Offline, each command then fails before it looks at the sign-in, `logout` included, and the sign-in stays stored. With them, `logout` removes the stored sign-in offline too. It still fails, with `OAuthRequestFailedError`, because the issuer could not be told to revoke it.

## Where the sign-in is kept

You choose the `directory`. The package has no default. With the `AppDirs` layer above it is:

| System | Directory |
| --- | --- |
| any, with an absolute `XDG_DATA_HOME` | `$XDG_DATA_HOME/example` |
| macOS | `~/Library/Application Support/example` |
| Windows | `%APPDATA%\example` |
| Linux | `~/.local/share/example`, the `fallbackDir` above |

Without `fallbackDir`, `AppDirs` answers `~/.example` on Linux when `XDG_DATA_HOME` is not set.

> **Programs share a sign-in only when they use the same directory.** An `XDG_DATA_HOME` that is set in a terminal is often not set for an MCP server that an editor starts. The two then have two directories, and the person signs in twice. Where that can happen, give both programs one path that does not depend on the environment, such as `dirs: { data: "/an/absolute/path" }` for `AppDirs.layer`.

<!-- -->

> **An encrypted file cannot be moved.** Its key belongs to its directory, so in another one the sign-in is `locked`. Sign out before you change the directory, and sign in again after.

One file holds one sign-in: that of one issuer, client id and `resource`. The store and the client must have the same three, or `Session.make` dies with a defect that names the ones that differ. Spread one constant into both, as `identity` above. The `resource` goes with the authorize URL, the exchange and each refresh.

## What the keychain protects

| Layer | How the tokens are kept |
| --- | --- |
| `TokenStore.layer` | a new file is encrypted where the keychain works, and plain where it does not; a file that is there keeps its form |
| `TokenStore.layerKeychain` | an encrypted file, or `keychain_unavailable` |
| `TokenStore.layerFile` | a plain file that only its owner can read (mode 0600) |
| `TokenStore.layerMemory` | the memory of this process, for tests |

The keychain is the login keychain on macOS, and on Linux the desktop's keyring through `secret-tool`. It keeps the key, and the file keeps the tokens, encrypted with AES-256-GCM.

- **A plain file stays plain.** `TokenStore.layer` chooses the form when the file is first made, and each later write keeps it, a new sign-in included. A person who first signed in where the keychain did not work keeps a plain file where it does. To change that, sign out and sign in again, or use `layerKeychain`, whose next write encrypts the file.
- **It protects a copy of the encrypted file alone**, such as one in a synced folder. Without the key that copy is useless. A copy that also has the keychain, such as a backup of the whole home directory, is only as safe as the keychain's own password.
- **It does not protect against another program of the same person.** That program can ask the keychain for the key as this one does. On macOS with the login keychain unlocked, another process read it through the same `security` program and no prompt appeared.
- **Windows has no keychain here.** The file is plain, and mode bits do nothing there. The permissions of the person's profile are what protects it.
- **Over ssh, in a sandbox, or while the keychain is locked**, an encrypted sign-in is `locked`. It is never replaced by a plain one, and may work again later. Do not start a new sign-in by yourself.

## The HTTP client to give it

Give `OAuthClient.make` a plain client, such as `FetchHttpClient.layer`. Its request steps (`mapRequest`, `prependUrl`) are not used. Do not pass one with these:

- **`retry` below `transform`, `timeout` or another step built on `transform`.** It sends a refresh token again where this package cannot see it, and the issuer may end the sign-in. A transport that retries or redirects by itself does the same.
- **`retry` or `retryTransient` directly on the client.** The second attempt is refused, but it hides why the first one failed. A request made offline is then `no_answer` and not `not_sent`, and the sign-in is lost.
- **`followRedirects`.** It sends the form, with its secrets, wherever an answer points.
- **`filterStatusOk` with a `retry` on top of it, or with a step that replaces its error.** The issuer's refusal is hidden, and an ended sign-in looks like a lost connection. `filterStatusOk` alone, as the last step, does no harm.

Retry your own API's requests as you like, with a client of their own.

## When it fails

`session.accessToken` and `session.replaceToken` fail with `SignInRequiredError`, `OAuthRequestFailedError`, `TokenStoreError`, or the error of your `validate`. Route on `reason`:

| Error and `reason` | What to do |
| --- | --- |
| `SignInRequiredError`: `none`, `expired`, `in_doubt` | Ask the person to sign in. |
| `OAuthRequestFailedError`: `not_sent` | The person is offline. The sign-in is as it was. |
| `OAuthRequestFailedError`: `refused`, with a 4xx `status` and a `code` other than `invalid_grant` | The issuer refused the request itself. The sign-in is as it was. |
| `OAuthRequestFailedError`: `not_validated` | Your `validate` did not end in time. The new tokens are revoked, as far as the issuer can be reached and has a revocation endpoint, and the sign-in is removed, so the next call says `none`. Ask the person to sign in. |
| `OAuthRequestFailedError`: any other | It is not known what became of the refresh. The next call that needs one says `in_doubt`, unless `resendWithin` allows one more try. |
| `TokenStoreError`: `busy`, `io` | Try again. After a refresh that could not be saved, the session keeps the new tokens and saves them on the next call. |
| `TokenStoreError`: `locked` | The keychain cannot be reached here. |
| `TokenStoreError`: `malformed`, `newer_version` | The file is damaged, or a later version wrote it. Only `signOut` removes it. |

Where the issuer documents a grace period for a second use of a refresh token, pass `resendWithin` to `Session.make`, clearly shorter than that period. A refresh that got no answer is then tried once more.

## Several issuers

A program that lets the person choose an issuer may meet a bad one. It can send the browser on to an honest issuer with this sign-in's `state`, and the honest one's code would then go to the bad one, with the verifier that redeems it. [RFC 9207](https://www.rfc-editor.org/rfc/rfc9207) has an issuer name itself in the callback, as `iss`. `signIn` refuses a callback that names another issuer than the client's, and one that names none where the issuer's metadata says that it always does. It fails as `CallbackError` with the reason `issuer_mismatch`, and the code is sent to nobody.

- **An issuer that sends no `iss` and does not announce it is not covered.** The code of such an issuer looks like any other, so a program with several issuers stays exposed there. With one fixed issuer there is nothing to mix up.
- **Write the `issuer` exactly as the issuer does.** They are compared as strings, and a slash at the end counts, also where you give `endpoints` yourself.
- **Endpoints of your own say it themselves.** Add `issuerInCallback: true` where the metadata has `authorization_response_iss_parameter_supported`. `OAuthMetadata.discover` answers it.
- **Spread a client to wrap it, as in [Wrap a client](#wrap-a-client).** One rebuilt member by member has no issuer to check a callback against, and `Session.make` dies on it.
- **With `LoopbackCallback.listen` alone, pass the issuer yourself.** `OAuthClient.callbackIssuer(client)` answers an `Option` of the pair `{ issuer, issuerRequired }`:

  ```ts
  import { OAuthClient } from "@effected/oauth";
  import { LoopbackCallback } from "@effected/oauth/node";
  import { Option } from "effect";

  const listenFor = (client: OAuthClient.OAuthClient) =>
    LoopbackCallback.listen({ issuer: Option.getOrThrow(OAuthClient.callbackIssuer(client)) });
  ```

  Without the key `issuer` nothing is checked. Where it holds anything else than that pair, `undefined` included, `listen` dies. A callback of your own compares `iss` with the same `issuer` and `issuerRequired`.

## Wrap a client

Spread the client, and pass on what `refresh` is given. `Session.make({ client: logged(client) })` takes this one:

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

- **Write out both forms of `refresh`, and do not cast.** A cast to `typeof client.refresh` hides a service that the wrapper needs, an error of its own and an answer it lost, and each of these can cost the person the sign-in.
- **Pass `save` on.** The new tokens are then stored before the client answers. Where `save` was not called, the session stores the tokens that `refresh` answers, and a failure between the client's answer and the wrapper's loses them.
- **A wrapper that falls back after a failure answers the set it was given, never an earlier one.** The session takes any other set for a new one, and would store and send a refresh token that is already spent. Let a failure through where you can: after a fallback the refresh stays pending, and the next call that needs one says `in_doubt`. That holds offline too, where the failure itself would have cost nothing.
- **A wrapper that fails where the token was not sent fails as `OAuthRequestFailedError` with the operation `refresh` and the reason `not_sent`.** With another operation, such as `exchange`, the refresh stays pending.

## Refuse the wrong account

`validate` looks at each token set before anyone gets it. When it fails, the tokens are revoked and your error is the caller's.

```ts
import { OAuthClient } from "@effected/oauth";
import { Effect, Schema } from "effect";

class WrongAccount extends Schema.TaggedError<WrongAccount>()("WrongAccount", { message: Schema.String }) {}

const makeClient = OAuthClient.make({
  issuer: "https://issuer.example.com",
  clientId: "example-client",
  scopes: ["profile", "offline_access"],
  validate: ({ scope }) =>
    scope === undefined || scope.split(" ").includes("profile")
      ? Effect.void
      : Effect.fail(new WrongAccount({ message: "this account cannot read a profile" })),
});
```

## Use the parts

`Session` is made of parts that work alone. In a Worker or a browser, use the root with a callback of your own:

```ts
import { OAuthClient, Pkce } from "@effected/oauth";
import type { Redacted } from "effect";
import { Effect, Layer } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient } from "effect/http";

const Live = Layer.mergeAll(FetchHttpClient.layer, Digest.layerWebCrypto, SecureRandom.layerWebCrypto);
const redirectUri = "https://app.example.com/callback";

const connect = OAuthClient.make({
  issuer: "https://issuer.example.com",
  clientId: "example-client",
  scopes: ["profile"],
});

// Keep `state` and `verifier` for this person until the callback, and compare `state` with the one it brings.
// With several issuers, compare its `iss` with `Option.getOrThrow(OAuthClient.callbackIssuer(client))` too.
const begin = Effect.gen(function* () {
  const client = yield* connect;
  const { verifier, challenge } = yield* Pkce.make;
  const state = yield* Pkce.makeState;
  return { url: client.authorizeUrl({ challenge, state, redirectUri }), state, verifier };
}).pipe(Effect.provide(Live));

const finish = Effect.fn(function* (code: Redacted.Redacted<string>, verifier: Redacted.Redacted<string>) {
  const client = yield* connect;
  return yield* client.exchange({ code, verifier, redirectUri });
}, Effect.provide(Live));
```

On Node, `Session` does the refreshing for you. A program that calls the client's `refresh` itself lets one run at a time and passes `save`. After a failure, `OAuthClient.isRefreshTokenUnspent(error)` says whether the refresh token may be sent again. It is `true` for two cases of the table in [When it fails](#when-it-fails), `not_sent` and the issuer's own refusal, and `false` for everything else.

It judges the error alone. Where an earlier refresh with the same token got no usable answer, the token stays in doubt whatever this error says. Nor can it see a retry inside your HTTP client, or that your `validate` failed with such an error of another client.

## When your package emits declarations

TypeScript refuses an exported effect built on `Session.make` or `session.signIn`, with error TS2883, where its inferred type needs a module of `./node` that the file does not import. Import the entry as one namespace, and every type has a name:

```ts
import { OAuthClient } from "@effected/oauth";
import * as OAuthNode from "@effected/oauth/node";
import { Effect } from "effect";

const client = OAuthClient.make({
  issuer: "https://issuer.example.com",
  clientId: "example-client",
  scopes: ["profile", "offline_access"],
});

export const session = Effect.flatMap(client, (client) => OAuthNode.Session.make({ client }));
```

Or annotate the export:

```ts
import { OAuthClient, type OAuthMetadata } from "@effected/oauth";
import { Session, type TokenStore } from "@effected/oauth/node";
import { Effect } from "effect";
import type { HttpClient } from "effect/http";

const client = OAuthClient.make({
  issuer: "https://issuer.example.com",
  clientId: "example-client",
  scopes: ["profile", "offline_access"],
});

export const session: Effect.Effect<
  Session.Session,
  OAuthMetadata.OAuthMetadataError,
  HttpClient.HttpClient | TokenStore.TokenStore
> = Effect.flatMap(client, (client) => Session.make({ client }));
```

Write `Session.Session<E>` where the client's `validate` fails with `E`. The annotation of an effect that signs in names more:

- Its errors are also `OAuthClient.OAuthRequestFailedError`, `LoopbackCallback.CallbackError`, `TokenStore.TokenStoreError` and the `E` of `validate`, with `Session.SignInRequiredError` where it reads `accessToken`, and `Browser.BrowserError` where it calls `signIn` without `open`.
- Its services are also `Digest.Digest` and `SecureRandom.SecureRandom`, with `ChildProcessSpawner.ChildProcessSpawner` where a browser is opened, by `signIn` without `open` or by your own `Browser.open`.

In a file that derives from an annotated export, `Effect.Error<typeof signIn>` and `Effect.Services<typeof signIn>` spare you the list.

## Testing

`TestAuthServer` rotates refresh tokens and ends a sign-in on a second use, as a strict issuer does. `next` sets what happens to one request. For a client with settings of its own, give the server the same `issuer` and `endpoints`, and with `accessToken` the text of its tokens, such as a JWT whose claims your `validate` reads. The grant it is given has a `count`, for a text of its own per grant. With `issuerInCallback` it names its issuer in the callback, and `authorize` answers `iss` for you to pass on.

```ts
import { OAuthClient } from "@effected/oauth";
import { Session, TokenStore } from "@effected/oauth/node";
import { TestAuthServer } from "@effected/oauth/testing";
import { Effect, Layer } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient } from "effect/http";

const test = Effect.gen(function* () {
  const server = TestAuthServer.make({ expiresIn: 1 });
  const client = yield* OAuthClient.make({
    issuer: server.issuer,
    clientId: "example-client",
    scopes: ["profile"],
  }).pipe(Effect.provide(server.layer));
  const session = yield* Session.make({ client });

  yield* session.signIn({
    // The person says yes, and the browser goes back to the program.
    open: (url) =>
      Effect.gen(function* () {
        const { code, state } = yield* server.authorize(url);
        const callback = new URL(new URL(url).searchParams.get("redirect_uri") ?? "");
        callback.search = new URLSearchParams({ code, state }).toString();
        yield* HttpClient.get(callback).pipe(Effect.provide(FetchHttpClient.layer), Effect.orDie);
      }),
  });

  yield* server.next("offline");
  const error = yield* Effect.flip(session.accessToken); // OAuthRequestFailedError, "not_sent"
  const token = yield* session.accessToken; // and the sign-in is still good
  return { error, token };
}).pipe(Effect.provide(Layer.mergeAll(TokenStore.layerMemory, Digest.layerWebCrypto, SecureRandom.layerWebCrypto)));
```

`TokenStore.layerMemory` is a store that works, with a real lock. For one that fails, such as a locked keychain or a write that does not succeed, stub the members that matter with `TokenStore.layerTest`, or `TokenStore.makeTest` for the bare value:

```ts
import { TokenStore } from "@effected/oauth/node";
import { Effect } from "effect";

const Locked = TokenStore.layerTest({
  read: Effect.fail(TokenStore.TokenStoreError.make({ reason: "locked", message: "the keychain is locked" })),
});
```

`read`, `write`, `clear` and `protection` die when they run without a stub, and the defect names the member. `withLock` without one runs its effect and keeps nobody out.

## License

[MIT](LICENSE)
