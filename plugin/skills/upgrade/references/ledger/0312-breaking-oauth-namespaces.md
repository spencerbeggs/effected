---
id: "0312"
title: "oauth: one namespace per module, so yield* TokenStore is yield* TokenStore.TokenStore, OAuthClientOptions is OAuthClient.Options, and Pkce.state is Pkce.makeState"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_$\"'])(OAuthClientOptions|OAuthEndpoints|StoredTokenSet|LoopbackCallbackOptions|LoopbackListener|SessionOptions|TokenStoreOptions|TokenStoreShape|TestAuthServerOptions)([^A-Za-z0-9_$]|$)", "(import|export)[^A-Za-z0-9_$].*[^A-Za-z0-9_$](CallbackIssuer|OAuthMetadataError|BrowserError|CallbackError|SignInOptions|SignInWithOpenOptions|SignInRecord|TokenStoreError|TestAuthBehaviour|TestAuthGrant|TestAuthRequest)[^A-Za-z0-9_$].*from[[:space:]]+[\"']@effected/oauth(/node|/testing)?[\"']", "^[[:space:]]*(type[[:space:]]+)?(CallbackIssuer|OAuthMetadataError|BrowserError|CallbackError|SignInOptions|SignInWithOpenOptions|SignInRecord|TokenStoreError|TestAuthBehaviour|TestAuthGrant|TestAuthRequest)([[:space:]]+as[[:space:]]+[A-Za-z0-9_$]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_$])Pkce[.]state([^A-Za-z0-9_$]|$)", "(^|[^A-Za-z0-9_$\"'`])TokenSet[.]Stored([^A-Za-z0-9_$>;\"'`]|$)", "=[[:space:]]*([A-Za-z0-9_$]+[.])?TokenSet[.]Stored;", "(^|[^A-Za-z0-9_$.])TokenSet[.](make|makeEffect|makeOption|fields|mapFields|annotate|pipe|ast|Type|Encoded)([^A-Za-z0-9_$]|$)", "(^|[^A-Za-z0-9_$.])TokenStore[.](of|use|useSync|key|Service|pipe)([^A-Za-z0-9_$]|$)", "(^|[^A-Za-z0-9_$])(yield[*]|typeof|keyof|extends|implements)[[:space:]]+(OAuthClient|TokenStore|TestAuthServer)([^A-Za-z0-9_$.]|$)", "(^|[^A-Za-z0-9_$])(new|typeof|instanceof)[[:space:]]+TokenSet([^A-Za-z0-9_$.]|$)", "[(|<:&=[][[:space:]]*(OAuthClient|TokenStore|TestAuthServer)[[:space:]]*([);>,|&{}=<]|[[][]]|[[][\"']|]|$)", "([(][[:space:]]*TokenSet[[:space:]]*[,)]|,[[:space:]]*TokenSet[[:space:]]*[)])", ",[[:space:]]*(OAuthClient|TokenStore|TestAuthServer)[[:space:]]*([);>|&]|])", "[(<].*,[[:space:]]*(OAuthClient|TokenStore|TestAuthServer)[[:space:]]*,", "(^|[^A-Za-z0-9_$])(as|satisfies|return)[[:space:]]+(OAuthClient|TokenStore|TestAuthServer)[[:space:]]*([);,>|&<[]|]|$)", "^(\t\t|     )[[:space:]]*(OAuthClient|TokenStore|TestAuthServer)[[:space:]]*([);>|&<]|,?$)", "(^|[^A-Za-z0-9_$])spyOn[(][[:space:]]*(Browser|LoopbackCallback|OAuthClient|OAuthMetadata|Pkce|Session|TestAuthServer|TokenSet|TokenStore)[^A-Za-z0-9_$]", "import[[:space:]]+(type[[:space:]]+)?[*][[:space:]]*as[[:space:]]+[A-Za-z0-9_$]+[[:space:]]+from[[:space:]]+[\"']@effected/oauth(/testing)?[\"']|(^|[^A-Za-z0-9_$])(import|require)[(][[:space:]]*[\"']@effected/oauth(/node|/testing)?[\"']", "(^|[^A-Za-z0-9_$])export[[:space:]]+(type[[:space:]]+)?([*]|[{]).*from[[:space:]]+[\"']@effected/oauth(/node|/testing)?[\"']"]
exclude: ["*.md"]
---

`@effected/oauth` exported every name flat. Each of its three entries now exports namespaces, one per module, and nothing else:

| Entry | Namespaces |
| --- | --- |
| `@effected/oauth` | `OAuthClient`, `OAuthMetadata`, `Pkce`, `TokenSet` |
| `@effected/oauth/node` | `Browser`, `LoopbackCallback`, `Session`, `TokenStore` |
| `@effected/oauth/testing` | `TestAuthServer` |

**Work in this order:** the four error names (entries 0301 to 0304), because their searches also find the strings that no compiler checks; then the tables below; then entries 0305 to 0308, 0311, 0313, 0314, 0315 and 0316, which are written in the new names. Entry 0300 asks for no change. Entries 0309 and 0310 are adoptions: do them last. Do 0306 before you run the program: in code that is not type-checked it decides whether a callback's issuer is checked.

```ts
// before
import { OAuthClient, type OAuthClientOptions, Pkce, TokenSet } from "@effected/oauth";
import { TokenStore, type TokenStoreShape } from "@effected/oauth/node";
import { Effect, Layer, Schema } from "effect";

const connect = (options: OAuthClientOptions<never, never>) => OAuthClient.make(options);
const begin = Effect.all([Pkce.make, Pkce.state]);
const Stored = Schema.fromJsonString(TokenSet.Stored);
const layer = (store: TokenStoreShape) => Layer.succeed(TokenStore, store);
const read = Effect.flatMap(TokenStore, (store) => store.read);
```

```ts
// after
import { OAuthClient, Pkce, TokenSet } from "@effected/oauth";
import { TokenStore } from "@effected/oauth/node";
import { Effect, Layer, Schema } from "effect";

const connect = (options: OAuthClient.Options<never, never>) => OAuthClient.make(options);
const begin = Effect.all([Pkce.make, Pkce.makeState]);
const Stored = Schema.fromJsonString(TokenSet.FromStored);
const layer = (store: TokenStore.Shape) => Layer.succeed(TokenStore.TokenStore, store);
const read = Effect.flatMap(TokenStore.TokenStore, (store) => store.read);
```

**An import that names a module still resolves, and then fails at the first use.** These need the name inside:

| Old | New |
| --- | --- |
| `yield* TokenStore`, `Layer.succeed(TokenStore, ...)`, `TokenStore.of(...)`, `TokenStore` as a type | `TokenStore.TokenStore` in the same place |
| `TokenSet.make(...)`, `new TokenSet(...)`, `instanceof TokenSet`, `TokenSet` as a schema or a type | `TokenSet.TokenSet` in the same place |
| `OAuthClient` and `Session` as types | `OAuthClient.OAuthClient`, `Session.Session`. They are no classes any more: entry 0314 |
| `TestAuthServer` as a type | `TestAuthServer.TestAuthServer` |

- The typecheck reports each. In a file it does not read, most fail when they run: a `yield*` of a namespace dies and `TokenSet.make` is not a function. `Layer.succeed(TokenStore, ...)` says nothing: it provides a service that nobody asks for.
- These calls read as before: `OAuthClient.make` and `.callbackIssuer` (whose answer changed: entry 0306), `OAuthMetadata.discover`, `Pkce.make` and `.challengeOf`, `TokenSet.isExpired`, `Browser.open`, `LoopbackCallback.listen`, `Session.make`, `TestAuthServer.make`, and the `TokenStore` layers `layer`, `layerFile`, `layerKeychain` and `layerMemory`.

These names changed. Rename in this order, because `TokenSet.Stored` is an old name and a new one: the codec becomes `TokenSet.FromStored` before `StoredTokenSet` becomes `TokenSet.Stored`.

| Old | New |
| --- | --- |
| `OAuthClientOptions` | `OAuthClient.Options` |
| `OAuthEndpoints` | `OAuthMetadata.Endpoints` |
| `Pkce.state` | `Pkce.makeState` |
| `TokenSet.Stored`, the codec | `TokenSet.FromStored` |
| `StoredTokenSet`, the type of what the codec writes | `TokenSet.Stored` |
| `LoopbackCallbackOptions`, `LoopbackListener` | `LoopbackCallback.Options`, `LoopbackCallback.Listener` |
| `SessionOptions` | `Session.Options` |
| `TokenStoreOptions`, `TokenStoreShape` | `TokenStore.Options`, `TokenStore.Shape` |
| `TestAuthServerOptions` | `TestAuthServer.Options` |
| `OAuthExpired`, `OAuthRequestFailed`, `OAuthSaveFailed` | `OAuthClient.OAuthExpiredError`, `OAuthClient.OAuthRequestFailedError`, `OAuthClient.OAuthSaveFailedError` (entries 0301 to 0303) |
| `SignInRequired` | `Session.SignInRequiredError` (entry 0304) |

**`TokenSet.Stored` changed its meaning**: it was the codec and is now a type. Code that is not type-checked hands `undefined` to a schema function, which throws.

These kept their name and moved into a module. Write `LoopbackCallback.CallbackError` where you wrote `CallbackError`:

| Module | Names |
| --- | --- |
| `OAuthClient` | `CallbackIssuer` |
| `OAuthMetadata` | `OAuthMetadataError` |
| `Browser` | `BrowserError` |
| `LoopbackCallback` | `CallbackError` |
| `Session` | `SignInOptions`, `SignInWithOpenOptions` |
| `TokenStore` | `SignInRecord`, `TokenStoreError` |
| `TestAuthServer` | `TestAuthBehaviour`, `TestAuthGrant`, `TestAuthRequest` |

The answer of `Pkce.make`, which had no name, is `Pkce.Pair`.

- Check every name against the installed `.d.ts`.
- **Move all installed copies of `@effected/oauth` together**, and check with `pnpm why -r @effected/oauth` that one version is left. A `Session` of one version over a client of the other does not know that client's errors, so one refresh while the person is offline costs them the sign-in. No refresh token is sent twice for it, unless `resendWithin` allows it. Entries 0301 and 0302 have the detail.
- The key of the service `TokenStore`, the identifier of the `TokenSet` schema, the names of the spans and the stored file are unchanged, so a person who is signed in stays so.
- **Each module of the root is also a subpath**, such as `import * as OAuthClient from "@effected/oauth/OAuthClient"`, and a class can be imported from it by name. Under esbuild, import that one to drop the members you do not use. The modules of `./node` and `./testing` have none: `@effected/oauth/Session`, `@effected/oauth/node/Session` and every path under `internal/` do not resolve.
- If you import a subpath in a package that inlines these declarations with `bundledPackages` in its `effected.toml`, write `"@effected/oauth/*"` beside `"@effected/oauth"`. An entry without a glob matches only the specifier it spells.
- A test that replaces a function with `vi.spyOn(Browser, "open")` no longer works, because a module namespace cannot be changed. Give `signIn` an `open` of its own, or provide `TokenStore.layerTest` (entry 0310).
- **Nothing reports a re-export.** `export { TokenSet } from "@effected/oauth"`, `export * from "@effected/oauth"` and an import that a file exports again all compile, and your own users get a namespace where they had a class. Look at every `export` in a file that names the package: the search finds only the first two, each on one line. Either export the member, as `export { TokenSet } from "@effected/oauth/TokenSet"` does for a class of the root, or record the namespace as a breaking change of your package. The class alone has no `isExpired` and no codec, and `TokenStore.TokenStore` no layers, so the first can be a break for your users too.
- Entry 0020 belongs to an earlier release: its `TestAuthGrant` is `TestAuthServer.TestAuthGrant`.
- **Run the typecheck after the search: a file with no hit can still hold an old use.** These have no pattern:
  - `Session` and `TokenSet` as types, and `TokenSet` as the field of a schema, because other libraries have those names. Find them in the files that name the package: `git grep -lz "@effected/oauth" -- "*.ts" "*.tsx" | xargs -0 grep -nE "(^|[^A-Za-z0-9_$.])(Session|TokenSet)([^A-Za-z0-9_$.]|$)"`. It lists the import lines too, and misses a file that takes the types from another file of yours.
  - An import that names only modules. It is spelled the same in the new form.
  - A module's name alone on a line that is indented by one tab or by four spaces or fewer. It looks like a line of an import list.
  - `OAuthClient`, `TokenStore` or `TestAuthServer` as a type before a comment on the same line, as in `client: OAuthClient // the issuer's`.
  - A static that is destructured, as in `const { state } = Pkce` or `const { Stored } = TokenSet`.
  - A name under an import alias, and a namespace import of `@effected/oauth/node`, which is right in the new form too (entry 0315).
- The compiler reports each of those in typed code, but no re-export. In JavaScript, or behind a cast to `any`, search for the names by hand.
- The patterns also match correct code: a class imported by name from its subpath, `TokenSet.Stored` as the new type, a namespace alone on a deeply indented line, a re-export that you mean to be a namespace, and another library's `SessionOptions`, `TokenStore`, `BrowserError` or `CallbackError`. Leave such a hit.
