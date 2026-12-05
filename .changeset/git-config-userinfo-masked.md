---
"@effected/git": minor
---

## Bug Fixes

### Security: credentials in config keys are masked

A git config key or section can embed a URL with credentials, as in `url.https://user:token@host/.insteadOf`. Such userinfo is now masked everywhere the package records a config key or section:

* span attributes of the config operations (`configGet`, `configGetAll`, `configSet`, `configUnset`, `configRemoveSection`, `configRenameSection` and the rest)
* `GitCommandError.args`, its message and its captured stderr
* `GitInvocation.redactedArgs`

Masking covers the whole key, so userinfo containing whitespace is masked too. The key keeps its shape (scheme, host and `.insteadOf` stay readable). Upgrade if your application stores credentials in `url.*` config keys and exports traces, logs or error reports.
