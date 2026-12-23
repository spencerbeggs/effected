---
id: "0155"
title: "github: InstallationTokenStore has a string key, and a token request can name permissions and repositories"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.44.0"
detect: ["InstallationTokenStore(Shape|,|[)]|[.]of|[.]layerTest|[.]makeTest)", "GitHubAppError.*[.]kind"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["github-narrowed-installation-tokens"]
---

`InstallationTokenStore`'s `get` and `set` take a string key in place of the installation id as a number. It is the id in decimal for a token that is not narrowed, and the id, a colon and 16 hexadecimal digits for a narrowed one.

- **Where you implement the store**, take the key as it is, and do not parse it into a number or cut it. A store on Cloudflare KV, before:

  ```ts
  const store: InstallationTokenStoreShape = {
    get: (installationId: number) => read(`installation-token:${installationId}`),
    set: (installationId: number, encoded, ttl) => write(`installation-token:${installationId}`, encoded, ttl),
  };
  ```

  and after:

  ```ts
  const store: InstallationTokenStoreShape = {
    get: (key: string) => read(`installation-token:${key}`),
    set: (key: string, encoded, ttl) => write(`installation-token:${key}`, encoded, ttl),
  };
  ```

  The tokens already stored are still found. Keep the encryption of the value as it is.
- **Where the store is a `Map` with number keys or a table with an integer column**, make the key text. SQLite refuses a narrowed key in an `INTEGER PRIMARY KEY`, and a store that swallows its failures then caches nothing.
- **Where you delete the tokens of one installation**, delete the key equal to the id and the keys that begin with `<id>:`. The id alone no longer covers the narrowed tokens, and as a prefix without the colon it also matches other installations: `42` matches 421.
- **Where you match every `kind` of `GitHubAppError`**, add `"permission"`: the installation lacks a permission that was asked for, or has it at a lower level, and a person has to accept it.

Offer the new fields where a program needs less than the whole installation: `permissions`, and `repositories` or `repositoryIds`, on the request of `token`, `scopedToken`, `cachedToken`, `clientLayer` and `cachedClientLayer`. Replace a hand-written call to the access-tokens route with them. `GitHubToken.provision` in `@effected/github-actions` does not take them.

Where the program reads GitHub's status through a cast of `GitHubAppError`'s `cause`, read the error's own optional `status`.

Check each shape against the installed `.d.ts`.
