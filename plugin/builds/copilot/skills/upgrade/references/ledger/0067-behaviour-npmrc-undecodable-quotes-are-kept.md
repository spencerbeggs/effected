---
id: "0067"
title: "npm, pnpm: a double-quoted npmrc value that is not valid JSON keeps its quotes, and a replaced scalar leaves its list"
kind: behaviour
shows: behavioural
applies:
  "@effected/npm": ">=0.43.0"
  "@effected/pnpm": ">=0.11.2"
detect: ["(^|[^A-Za-z0-9_])(parseNpmrc|NpmConfig|PnpmNpmConfig)([^A-Za-z0-9_]|$)", "^[[:space:]]*[^[:space:]#;=]+[[:space:]]*=[[:space:]]*\"([^\"\\\\]|\\\\[\"\\\\/bfnrtu])*\\\\([^\"\\\\/bfnrtu]|u[0-9A-Fa-f]{0,3}[^0-9A-Fa-f])", "^[[:space:]]*[^[:space:]#;=]+[[:space:]]*=[[:space:]]*\"([^\"\\\\$]|\\\\.|\\$[{])*\"([[:space:]]*,|[^[:space:],\"]).*\"[[:space:]]*$", "^[[:space:]]*[^[:space:]#;=]+[[:space:]]*=[[:space:]]*\"[^\"]*[[:cntrl:]].*\"[[:space:]]*$"]
exclude: ["*.md"]
---

- `parseNpmrc`, `NpmConfig` and `PnpmNpmConfig` stripped the double quotes of any quoted key or value. One that is not valid JSON now keeps them, as npm and pnpm keep them. A backslash that is not a JSON escape is the usual cause: `cafile="C:\certs\ca.pem"` reads with its quotes. So do a value that quotes each item (`"a","b"`) and one holding a raw tab.
- Rewrite such a value without quotes, or double each backslash. The last three search patterns find one in an npmrc: a backslash, inner quotes and a raw tab. They can also match a quoted assignment in another kind of file, which needs no change.
- `NpmConfig.list(key)` drops a scalar line that a later scalar line replaced before the first `key[]=` line. It kept every one before.
- `NpmConfig.lists` and `list(key)` held `key[]=` lines as written, credentials included. A credential key such as `//host/:_authToken[]` now has no list, and a proxy or other URL line loses its userinfo. Read the originals as `JSON.parse(Redacted.value(config.secrets["proxy[]"]))`. The scalar `settings` also lose userinfo whose password holds an unescaped `#`, `/` or `?`.
