---
id: "0313"
title: "oauth: ./node and ./testing no longer export the types of the root"
kind: breaking
shows: typed
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(import|export)[^A-Za-z0-9_$].*[^A-Za-z0-9_$](CallbackIssuer|OAuthClient|OAuthClientOptions|OAuthEndpoints|OAuthExpired|OAuthMetadataError|OAuthRequestFailed|OAuthSaveFailed|StoredTokenSet|TokenSet)[^A-Za-z0-9_$].*from[[:space:]]+[\"']@effected/oauth/node[\"']", "(import|export)[^A-Za-z0-9_$].*[^A-Za-z0-9_$]OAuthEndpoints[^A-Za-z0-9_$].*from[[:space:]]+[\"']@effected/oauth/testing[\"']", "import[(][[:space:]]*[\"']@effected/oauth/node[\"'][[:space:]]*[)][.](CallbackIssuer|OAuthClient|OAuthClientOptions|OAuthEndpoints|OAuthExpired|OAuthMetadataError|OAuthRequestFailed|OAuthSaveFailed|StoredTokenSet|TokenSet)([^A-Za-z0-9_$]|$)"]
exclude: ["*.md"]
---

`@effected/oauth/node` also exported ten types that belong to the root, and `@effected/oauth/testing` exported `OAuthEndpoints`. Neither does now. Import them from `@effected/oauth`, by the names they have there:

| Old, from `./node` or `./testing` | New, from `@effected/oauth` |
| --- | --- |
| `OAuthClient`, `OAuthClientOptions`, `CallbackIssuer` | `OAuthClient.OAuthClient`, `OAuthClient.Options`, `OAuthClient.CallbackIssuer` |
| `OAuthExpired`, `OAuthRequestFailed`, `OAuthSaveFailed` | `OAuthClient.OAuthExpiredError`, `OAuthClient.OAuthRequestFailedError`, `OAuthClient.OAuthSaveFailedError` |
| `OAuthEndpoints`, `OAuthMetadataError` | `OAuthMetadata.Endpoints`, `OAuthMetadata.OAuthMetadataError` |
| `TokenSet`, `StoredTokenSet` | `TokenSet.TokenSet`, `TokenSet.Stored` |

```ts
// before
import { Session, type TokenSet } from "@effected/oauth/node";

// after
import type { TokenSet } from "@effected/oauth";
import { Session } from "@effected/oauth/node";
```

- They were types only, so nothing changes when the program runs. The compiler reports each import that is left.
- The root is safe to import beside `./node`: it loads no `node:` module.
- Read entry 0312 for the names that `./node` and `./testing` still have, each inside its module.
- The search finds an import on one line. In an import list over several lines it does not find `OAuthClient` or `TokenSet`, whose line looks the same in an import from the root. Entries 0301 to 0303 and 0312 find the other eight there. The compiler finds them all, and a name read through a namespace import of `./node` as well.
