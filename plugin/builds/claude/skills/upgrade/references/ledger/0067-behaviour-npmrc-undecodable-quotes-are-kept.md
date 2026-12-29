---
id: "0067"
title: "npm, pnpm: a double-quoted npmrc value that is not valid JSON keeps its quotes, and a replaced scalar leaves its list"
kind: behaviour
shows: behavioural
applies:
  "@effected/npm": ">=0.43.0"
  "@effected/pnpm": ">=0.11.2"
detect: ["(^|[^A-Za-z0-9_])(parseNpmrc|NpmConfig|PnpmNpmConfig)([^A-Za-z0-9_]|$)", "^[[:space:]]*[^[:space:]#;=]+[[:space:]]*=[[:space:]]*\"[^\"]*\\\\[^\"\\\\/bfnrtu]"]
exclude: ["*.md"]
---

- `parseNpmrc`, `NpmConfig` and `PnpmNpmConfig` stripped the double quotes of any quoted key or value. One that is not valid JSON now keeps them, as npm and pnpm keep them. A backslash that is not a JSON escape is the usual cause: `cafile="C:\certs\ca.pem"` reads with its quotes.
- Rewrite such a value without quotes, or double each backslash. The second search pattern finds one in an npmrc.
- `NpmConfig.list(key)` drops a scalar line that a later scalar line replaced before the first `key[]=` line. It kept every one before.
