---
id: "0311"
title: "oauth: a session over a client without validate is a plain Session, not one of OAuthRequestFailed"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_$])Session<[^>]*OAuthRequestFailed(Error)?([^A-Za-z0-9_$]|$)", "(^|[^A-Za-z0-9_$])Session[.]make<"]
exclude: ["*.md"]
---

Read entry 0312 first: it gives the order of the work and the imports.

Write `Session` without a type argument for a client that has no `validate`:

```ts
// before
const session: Session<OAuthRequestFailed> = yield* Session.make({ client });

// after
const session: Session.Session = yield* Session.make({ client });
```

- `Session.make` used to read the client's own error class as what `validate` fails with. It now answers `Session.Session<E>` with `E` what `validate` fails with besides that class, and `never` where there is nothing else.
- An annotation with the old argument still compiles, under the class's new name (entry 0302). What stops is a place that asks for exactly the same type, such as a `Ref`, a `Deferred` or a `Queue` of `Session<OAuthRequestFailed>`. Drop the argument there.
- `Session.make<never>({ client })`, which went round this, still compiles. Drop its argument too.
- The errors of `signIn`, `accessToken`, `replaceToken` and `signOut` are the same, and nothing changes when the program runs.
- The search does not find a type that breaks over two lines. Other libraries have a `Session` too: skip those.
