---
id: "0029"
title: "github-actions: narrower context reads, a trimmed input, a fake runner token endpoint and a checkout failure classifier"
kind: adopt
shows: behavioural
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["ACTIONS_ID_TOKEN_REQUEST_URL", "ActionInput\\.(string|redacted)\\(", "\"Checkout[A-Za-z]*Error\"", "\\.(github|runner)\\.(workspace|temp|os|repository)", "GitHubMarkdown\\.(heading|list)\\("]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

Several additions to `@effected/github-actions` replace code an action tends to write by hand. Nothing breaks if you adopt none of them.

- **`pickGitHub(...keys)` and `pickRunner(...keys)` on `ActionEnvironment`.** Where the program reads the whole `github` or `runner` context and uses one or two fields, read only those: the read then fails only for a variable it asked for, and a test or a bundle harness no longer has to set every context variable.
- **`ActionInput.trimmed(name)`.** Where an `ActionInput.string` read is followed by a `.trim()` and an emptiness check, use `trimmed`: surrounding whitespace is removed and a blank value counts as absent, so `Config.withDefault` and `Config.option` apply to it.
- **`TestOidcRunner.make(options?)`.** Where a test builds its own stand-in for the runner's token endpoint (a match on `ACTIONS_ID_TOKEN_REQUEST_URL` in test code), replace it: `make` returns the environment values the live `OidcTokenIssuer.layer` reads, an `HttpClient` layer answering the token-request route, and the `TestIssuer` that signs, created under the issuer name `ActionsOidc.verify` accepts.
- **`ActionInput.trimmedRedacted(name)`.** The same rule for a secret input read with `ActionInput.redacted`: a whitespace-only token is absent, and the value is trimmed before it is wrapped.
- **`TestOidcRunner`'s `handle(request)`.** Where a suite runs the built bundle as a child process and relays a loopback request to a fake endpoint, mount `handle` on the test's own server: it takes a web-standard `Request` and answers a `Response`.
- **`GitHubMarkdown.text(value)`.** Where a heading, a paragraph or a list item carries text the action did not write (an input, a file name, a key from a parsed document), pass it through `text` so it renders as the characters given.
- **`Checkout.classify(error)`.** Where code switches on `_tag` strings to tell why a checkout failed, call `classify` and switch on its result, a closed union of kinds. `CheckoutFailure` is the union `checkout` fails with.

Check each shape against the installed `.d.ts`.
