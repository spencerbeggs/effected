---
id: "0314"
title: "oauth: OAuthClient and Session are interfaces, so instanceof is gone"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_$])instanceof[[:space:]]+([A-Za-z0-9_$]+[.])?(OAuthClient|Session)([^A-Za-z0-9_$.]|$)", "([iI]nstance[oO]f|toBeInstanceOf)([(]|[(].*,)[[:space:]]*([A-Za-z0-9_$]+[.])?(OAuthClient|Session)[[:space:]]*[,)]"]
exclude: ["*.md"]
---

`OAuthClient` and `Session` were classes and are interfaces: `OAuthClient.OAuthClient` and `Session.Session` are types, and `OAuthClient.make` and `Session.make` answer plain objects.

Replace an `instanceof` with a look at a member:

```ts
// before
const revoker = (value: OAuthClient | undefined) => (value instanceof OAuthClient ? value.revoke : undefined);
const isSession = (value: object) => value instanceof Session;

// after
const revoker = (value: OAuthClient.OAuthClient | undefined) => value?.revoke;
const isSession = (value: object): value is Session.Session => "signIn" in value && "replaceToken" in value;
```

- The compiler refuses `instanceof` on the namespace (TS2359) and on the interface. In code that is not type-checked it throws: the right-hand side is not callable. `assert.instanceOf(...)` and `toBeInstanceOf(...)` fail too. Assert on what the client or the session answers instead.
- `constructor.name` of either is `Object`, which shows only in a snapshot or a log that prints one.
- `TokenSet`, `TokenStore`, `TestAuthServer` and the errors are still classes, inside their modules: `value instanceof TokenSet.TokenSet`.
- **A wrapper made by a spread works as before**, and keeps what the client carries: `{ ...client, refresh }`. One built member by member is now refused (entry 0308). A `refresh` of your own that passes its options on is a function with two overloads, one with `save` and one without, because the client's is: an arrow function that takes both answers TS2322, and one whose parameter has no type, such as `refresh: (options) => client.refresh(options)`, answers TS7006. "Wrap a client" in the README of `@effected/oauth` has the function to copy.
- **Replace a cast of that function, `as typeof client.refresh`, with the two overloads.** The cast hides a service that the wrapper needs, an error of its own and an answer it lost, and each of these can cost the person the sign-in. Do not drop `save` to please the compiler either: entry 0300 says what that costs.
- The search finds an `instanceof` and an assertion of it on one line, whichever library the `Session` is from: skip the others. It does not find a class under an import alias, or one that is handed to a helper of your own, such as `isA(OAuthClient)`. The compiler finds those where they ask for a class.
