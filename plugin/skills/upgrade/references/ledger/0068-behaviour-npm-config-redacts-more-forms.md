---
id: "0068"
title: "npm, pnpm: more npmrc keys are secrets, and settings and lists drop the userinfo of more URL forms"
kind: behaviour
shows: behavioural
applies:
  "@effected/npm": ">=0.43.0"
  "@effected/pnpm": ">=0.11.2"
detect: ["(^|[^A-Za-z0-9_])(NpmConfig|PnpmNpmConfig|NpmConfigError)([^A-Za-z0-9_]|$)", "^[[:space:]]*(//[^[:space:]=]*:)?(_[A-Za-z]+|auth|authToken|password|otp)(\\[\\])?[[:space:]]*=", "^[[:space:]]*([^[:space:]#;=]*registry|(https?-)?proxy)(\\[\\])?[[:space:]]*=.*@"]
exclude: ["*.md"]
---

- `NpmConfig.settings` held any credential whose key was not exactly `_authToken`, `_auth`, `_password`, `key` or `cert`. Every key whose name starts with `_`, plus `auth`, `authToken`, `password`, `otp`, `key` and `cert` in any case, is now in `secrets` only. That includes a key under a `[section]` and variables such as `NPM_CONFIG__AUTHTOKEN`. Read one with `Redacted.value(config.secrets[key])`.
- A plain URL value is shorter where it held a password: `proxy=http://u:pw#x@host` left `http://u:pw` in `settings` and leaves `http://`. A single-quoted URL, `https:/u:pw@host` and most passwords holding an unescaped `#`, `;`, `/` or `?` lose their userinfo too. A form it does not recognize, such as a URL with no scheme in `registry`, still stays plain. `secrets` holds the value npm reads, and `transport`, `proxyFor` and `credentialFor` answer from it.
- `lists` and `list(key)` held `key[]=` lines as written. A credential key now has no list, and a URL line loses its userinfo. The originals are `JSON.parse(Redacted.value(config.secrets["proxy[]"]))`.
- A line whose key holds a secret is left out of the configuration: `//host/:_authToken abc` with no `=`, a URL with userinfo written as a key, and the body lines of a multi-line PEM `key`. Correct such a line in the npmrc: no package manager reads it.
- `NpmConfigError.key` is the key before `${VAR}` expansion. `variable` is absent when the name is not all upper case, so do not rely on it.
