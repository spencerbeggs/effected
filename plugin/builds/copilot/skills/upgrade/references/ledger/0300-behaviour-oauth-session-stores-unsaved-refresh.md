---
id: "0300"
title: "oauth: a Session stores the refreshed tokens of a wrapped client that did not pass save on"
kind: behaviour
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["[.]refresh[(][{][[:space:]]*tokens([[:space:]]*:[^,{}]*)?[[:space:]]*,?[[:space:]]*[}][)]"]
---

This applies to a program that gives `Session.make` a client with a `refresh` of its own, `{ ...client, refresh }`, which calls the client's `refresh` with `tokens` alone:

```ts
const wrapped = { ...client, refresh: ({ tokens }) => client.refresh({ tokens }) };
```

The session passes `save` to `refresh`, and only `save` stored the new tokens. A wrapper that dropped it lost them: the first call of `accessToken` answered the new token, and the store kept the old tokens with the refresh still pending. Every later call, in this process or another, then failed as `SignInRequired` with the reason `in_doubt`, and the person had to sign in again. After `refused`, the calls failed once the old access token had ended.

- The session now stores the new tokens that `refresh` answers where `save` was not called. Nothing has to change.
- A wrapper that answers the set it was given, as a fallback for a failed refresh, still leaves the refresh pending, as before: the issuer may have spent that refresh token.
- A wrapper that sends a request of its own, never calls the client's `refresh` and ignores `save` lost its tokens in the same way, and they are now stored too. The search cannot find that one.
- Passing `save` on is still right: `refresh: (options) => client.refresh(options)`, in TypeScript with the two overloads that entry 0314 names. The tokens are then stored before the client answers. Without it, whatever fails or stops between the client's answer and the wrapper's own loses them.
- A store that refuses the new tokens now fails that call as `TokenStoreError`, as it does for a client that passes `save` on. The next call stores and answers them.
- A wrapper that fails with an error of another request than the refresh: entry 0316.
- Delete a workaround that wrote the refreshed tokens to the `TokenStore` by hand.
- The search also finds a call of `refresh` outside a session, and a `refresh` of another library. Those did not change. It does not find a call that is written over several lines: read each `refresh` in an object that spreads a client.
