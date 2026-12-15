---
"@effected/lsp": minor
---

## Features

* `LspHandshakeOptions` accepts `workspaceFolders`, sent as `initialize`'s `workspaceFolders` as an editor such as VS Code sends them, and omitted from the request unless given. Omitted tells the server the client does not support workspace folders, `null` that it supports them but has none open, and an array the folders open. Each is an `LspWorkspaceFolder`, a new export with `uri` and `name`

## Bug Fixes

* The `error.type` a failed handler records on its trace span falls back to the error's class name when reading its `_tag` throws, where it used to record `_OTHER`
