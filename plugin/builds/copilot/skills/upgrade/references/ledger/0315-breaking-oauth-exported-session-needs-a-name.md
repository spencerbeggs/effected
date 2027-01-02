---
id: "0315"
title: "oauth: an exported session or sign-in without an annotation fails with TS2883 where declarations are emitted"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["^export[[:space:]]+((const|let)[[:space:]]+[A-Za-z0-9_$]+[[:space:]]*=|default[[:space:]]).*[^A-Za-z0-9_$.]Session[.]make[(<]", "^export[[:space:]]+((const|let)[[:space:]]+[A-Za-z0-9_$]+[[:space:]]*=|default[[:space:]]).*[sS]ession[.](signIn|accessToken|replaceToken|refused|signOut)([^A-Za-z0-9_$]|$)"]
exclude: ["*.md"]
---

This applies to a package that emits declarations (`declaration` or `composite` in its `tsconfig.json`, or a build that writes `.d.ts` files) and exports an effect, a layer or a class with a member, built on `Session.make` or on a session's `signIn`, `accessToken`, `replaceToken` or `signOut` with no type annotation. Such an export compiled before, and the compiler now refuses it:

```text
error TS2883: The inferred type of 'signIn' cannot be named without a reference to 'CallbackError' from '../node_modules/@effected/oauth/node/LoopbackCallback.js'. This is likely not portable. A type annotation is necessary.
```

The inferred type needs a module of `@effected/oauth/node` that the file does not import, often `TokenStore` or `LoopbackCallback`. Use one of these:

1. Import the entry as one namespace. Every type then has a name, and no annotation is needed:

   ```ts
   import * as OAuthNode from "@effected/oauth/node";

   export const session = Effect.flatMap(client, (client) => OAuthNode.Session.make({ client }));
   ```

2. Annotate the export, and import the modules that the annotation names as types:

   ```ts
   import type { OAuthMetadata } from "@effected/oauth";
   import { Session, type TokenStore } from "@effected/oauth/node";

   export const session: Effect.Effect<
     Session.Session,
     OAuthMetadata.OAuthMetadataError,
     HttpClient.HttpClient | TokenStore.TokenStore
   > = Effect.flatMap(client, (client) => Session.make({ client }));
   ```

- Write `Session.Session<E>` where the client's `validate` fails with `E`.
- An effect that signs in can also fail with `LoopbackCallback.CallbackError`, `OAuthClient.OAuthRequestFailedError` and `TokenStore.TokenStoreError`, one that reads `accessToken` also with `Session.SignInRequiredError`, and one that uses the default browser also with `Browser.BrowserError`. Take the list from the compiler.
- **A second file that derives an export from the first fails in the same way**, even where the first is annotated. Annotate it with `Effect.Error<typeof signIn>` and `Effect.Services<typeof signIn>`, which need no import of `./node`.
- The types of the root cause none of this. Do not import `@effected/oauth/node/LoopbackCallback`, the path in the message: it does not resolve.
- **`hits: none` does not clear you.** The search finds an exported value with no annotation where `Session.make`, or a receiver whose name ends in `session` and its member, stands on the line of the `export`. It does not find an export that spans several lines, such as an `Effect.gen`, a member of an exported class, such as `static readonly layer = Layer.effect(...)`, an exported function, another receiver, as in `session.pipe(Effect.flatMap((s) => s.signIn()))`, or a second file as above. Run the build or the typecheck that emits declarations, and look for `TS2883`.
