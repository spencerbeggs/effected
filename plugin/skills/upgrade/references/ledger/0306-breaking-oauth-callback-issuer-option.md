---
id: "0306"
title: "oauth: OAuthClient.callbackIssuer answers an Option, and LoopbackCallback.listen takes the pair as its issuer"
kind: breaking
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(=>|(^|[^A-Za-z0-9_$])return)[[:space:]]*[(]?([A-Za-z0-9_$]+[.])*callbackIssuer[(]", "[.][.][.][(]?([A-Za-z0-9_$]+[.])*callbackIssuer[(]", "(^|[^A-Za-z0-9_])listen[(][[:space:]]*([A-Za-z0-9_$]+[.])*callbackIssuer[(]", "callbackIssuer[(][^()]*[)][?]?[.]issuer", "=[[:space:]]*([A-Za-z0-9_$]+[.])*callbackIssuer[(]", "(^|[^A-Za-z0-9_])issuerRequired([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])listen[(][^;]*[{,][[:space:]]*issuer[[:space:]]*:[[:space:]]*[\"'`]"]
exclude: ["*.md"]
---

Pass the pair as `issuer`, and do not spread the answer:

```ts
// before: right
LoopbackCallback.listen({ ...OAuthClient.callbackIssuer(client), timeout: "1 minute" });

// after
LoopbackCallback.listen({ issuer: Option.getOrThrow(OAuthClient.callbackIssuer(client)), timeout: "1 minute" });
```

- `callbackIssuer` answered `{ issuer, issuerRequired }`, or `{}` for a client with no issuer to check against. It answers an `Option` of the pair now, with both fields always there. `listen` takes the pair as the one field `issuer`, and has no `issuerRequired` of its own.
- The compiler refuses the spread, alone or beside another option. **Look for it yourself in code that is not type-checked**, such as a JavaScript file, a cast or an `any`. There the spread of a `none` cannot be told from no options: it checks nothing, as the spread of `{}` did, and the program takes a callback that another issuer sent. The compiler also refuses `listen(OAuthClient.callbackIssuer(client))`, `issuer` as a string, `issuerRequired` beside it, and `.issuer` read from the answer.
- Use `Option.getOrThrow`. The answer is `none` for a client rebuilt member by member and for one made with another installed copy of `effect`. There the program ends before it takes a callback unchecked. Do not replace it with a fallback that leaves `issuer` out.
- In a callback of your own, take the pair out the same way and compare `iss` with its `issuer` and `issuerRequired` as before. Code that is not type-checked and reads the two fields from the `Option` gets `undefined` for both.
- In code that is not type-checked, `listen` dies instead of checking less than you asked for, and the defect names `Option.getOrThrow(OAuthClient.callbackIssuer(client))`. It dies on the spread of an `Option` that holds the pair, on the `Option` itself as the options or as `issuer`, on `issuerRequired` as an option of its own, and on an `issuer` that is a string, a pair without `issuerRequired`, `undefined` or `null`. So the call `listen({ issuer, issuerRequired: true })` with a string dies too. Where no issuer is to be checked, leave the key out: `issuer: Option.getOrUndefined(...)` dies for a client that has none.
- `Session.signIn` passes the issuer itself. A program that only uses `Session` changes nothing here.
- The types have the same change: both fields of `CallbackIssuer` are required, and the options of `listen` no longer extend it.
- The search does not find a spread of a variable that holds the answer, so follow each variable, `return` and arrow function that takes it from `callbackIssuer(`. Nor does it find `Object.assign({}, OAuthClient.callbackIssuer(client))`, a `callbackIssuer(client)` that stands alone on a line as an argument, or `listen({ issuer: ISSUER })` with the string in a variable. The compiler finds each of them where it reaches `listen`.
