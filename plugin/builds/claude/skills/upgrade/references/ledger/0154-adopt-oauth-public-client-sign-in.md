---
id: "0154"
title: "oauth: new @effected/oauth signs a person in from a CLI, an MCP server or a browser with PKCE and no client secret"
kind: adopt
shows: none
applies:
  "@effected/pnpm-plugin-effected": ">=0.32.0"
detect: ["code_verifier|code_challenge", "grant_type.{1,6}(refresh_token|authorization_code)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["oauth-initial", "oauth-catalog-entry"]
closes: [1792]
---

`@effected/oauth` is a new package, and the `effected` catalog lists it. This entry is keyed on the catalog plugin. Offer it where a program has its own authorization-code grant, and move no stored sign-in without asking: the person signs in once more.

- **Where a CLI or a local MCP server keeps a refresh token**, use `Session` and `TokenStore` from `@effected/oauth/node`. One process refreshes at a time, a token request is never repeated, and a new file is encrypted with a key in the system keychain where there is one. You choose the `directory`, and every program that shares the sign-in names the same one.
- **Where a browser app or a Worker exchanges a code**, use `Pkce` and `OAuthClient` from the root.
- **Where a test fakes the issuer by hand**, use `TestAuthServer` from `@effected/oauth/testing`.
- **Give `OAuthClient.make` an `HttpClient` with no `retry` and no `followRedirects`.** Either one can end a sign-in at an issuer that rotates refresh tokens.
- **Keep `GitHubUserAuth` from `@effected/github`** for a GitHub App's user flow, which has a client secret.

Check each shape against the installed `.d.ts`.
