---
id: "0308"
title: "oauth: Session.make dies on a client rebuilt member by member, which has no issuer to check a callback against"
kind: breaking
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_$.])authorizeUrl([^A-Za-z0-9_$]|$)", "(^|[^A-Za-z0-9_$])as[[:space:]]+([A-Za-z0-9_$]+[.])?OAuthClient([^A-Za-z0-9_$]|$)"]
exclude: ["*.md"]
---

This applies to a program or a test that gives `Session.make` a client which is neither what `OAuthClient.make` answered nor a spread of it:

```ts
// before: made a session, whose signIn took a callback from any issuer
Session.make({ client: { authorizeUrl: client.authorizeUrl, exchange: client.exchange, refresh, revoke: client.revoke } });

// after
Session.make({ client: { ...client, refresh } });
```

- `Session.make` now dies, before it reads the store or sends anything. The defect begins with `Session.make: the client names no issuer` and says how to build one. It is a defect and no typed failure, so the types do not change and `catchTag` does not find it.
- Spread the client and then replace the members that are your own. The spread keeps the issuer, which the client carries under a symbol. A copy by named members, a `pick`, or a class that holds a client and passes its calls on does not.
- Every client that `OAuthClient.make` answers is taken, with `endpoints` given or without, and so is a copy of a copy.
- In a test, do not build the client by hand. Make it with `OAuthClient.make` over the layer of `TestAuthServer` from `@effected/oauth/testing`, and spread that one.
- A client made with another installed copy of `effect` is refused too. `signIn` already died on it, after the person had signed in. A session that could still answer a stored access token, good by the clock, now dies at `make` too. Check with `pnpm why -r effect` that one copy is left.
- After this change `signIn` checks the issuer of every callback. One that names another issuer fails as `CallbackError` with the reason `issuer_mismatch`, also for a program that used to rebuild its client. Write the client's `issuer` exactly as the issuer does.
- The search finds each `authorizeUrl` that is not read from an object, and each cast to `OAuthClient`. A variable that holds the URL is found as well: skip it. It does not find a copy made by a helper, so look at what each `Session.make` is given.
