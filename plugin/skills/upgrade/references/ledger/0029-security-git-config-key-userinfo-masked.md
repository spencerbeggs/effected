---
id: "0029"
title: "Credentials embedded in git config keys are masked in spans, errors and redacted args"
kind: security
shows: none
applies:
  "@effected/git": ">=0.41.0"
detect:
  - "insteadOf"
  - "config(Get|GetAll|Set|Unset|RemoveSection|RenameSection)\\("
changesets: ["git-config-userinfo-masked"]
---

A git config key or section can embed a URL with credentials, as in `url.https://user:token@host/.insteadOf`. `@effected/git` now masks that userinfo everywhere it records a config key or section: the config operations' span attributes, `GitCommandError.args`, its message and its captured stderr, and `GitInvocation.redactedArgs`. The key keeps its shape (scheme, host and `.insteadOf` stay readable).

- Upgrade if the application stores credentials in `url.*` config keys and exports traces, logs or error reports. Treat traces and logs already exported from such a run as holding the credential, and rotate it.
- A test that asserted the raw key in a `GitCommandError` or in `redactedArgs` must expect the masked form.
