# @effected/oauth

## 0.3.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.31.1 | 0.31.2 |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/http | dependency | updated | 0.1.4 | 0.1.5 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/http | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.3.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/http | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.2.0

### Features

- The grant that `TestAuthServer` gives to `accessToken` has a `count`, from 1 and over every sign-in, for a different token per grant

### Documentation

- `Session.make` trusts the client and the store it is given: a getter or proxy of theirs that throws is a defect [#1813][#1813]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.30.0 | 0.30.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1813]: https://github.com/spencerbeggs/effected/pull/1813

## 0.1.0

### Features

- First release of `@effected/oauth`: sign-in for a program that acts for a person, such as a CLI or a local MCP server, with the authorization-code flow, PKCE and no client secret.

```ts
import { OAuthClient } from "@effected/oauth";
import { Session } from "@effected/oauth/node";
import { Console, Effect } from "effect";

const program = Effect.gen(function* () {
  const client = yield* OAuthClient.make({
    issuer: "https://issuer.example.com",
    clientId: "example-client",
    scopes: ["profile", "offline_access"],
  });
  const session = yield* Session.make({ client });
  yield* session.signIn({ open: (url) => Console.error(`Sign in at ${url}`) });
  return yield* session.accessToken;
});
```

- `OAuthClient` exchanges, refreshes and revokes. It sends each request once, and its error says whether a refresh token may be sent again

- `OAuthMetadata.discover` reads an issuer's endpoints from its published metadata, `Pkce` makes the random values of a sign-in, and `TokenSet` holds the tokens so that they print as `<redacted>`

- `@effected/oauth/node` has `Session`, which shares one sign-in between processes, lets one of them refresh at a time and refuses a store that is for another sign-in than the client, `TokenStore`, which keeps it in a private file that its `layer` encrypts when it first makes it with a macOS or Linux keychain at hand, `LoopbackCallback` and `Browser`

- A callback that names another issuer than the client's, or none where the issuer says that it always does, ends the sign-in and its code is sent to nobody (RFC 9207). `OAuthClient.callbackIssuer` gives a program that calls `LoopbackCallback.listen` itself what to check

- `@effected/oauth/testing` has `TestAuthServer`, an authorization server in memory that rotates refresh tokens and ends a sign-in on a second use, with an issuer, endpoints and access tokens of the test's own where it needs them

- The root and `./testing` have no `node:` import and run on Cloudflare Workers. [#1797][#1797]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/http | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1797]: https://github.com/spencerbeggs/effected/pull/1797
