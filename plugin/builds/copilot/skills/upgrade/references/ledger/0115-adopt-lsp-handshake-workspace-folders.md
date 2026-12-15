---
id: "0115"
title: "lsp: LspHandshakeOptions accepts workspaceFolders, sent in initialize as an editor sends them"
kind: adopt
shows: none
applies:
  "@effected/lsp": ">=0.15.0"
detect: ["workspaceFolders", "\"initialize\""]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-folders-open-lsp"]
closes: [1692]
---

`LspHandshakeOptions` in `@effected/lsp/testing` accepts `workspaceFolders`, sent as `initialize`'s `workspaceFolders` and left out of the request unless given. Omitted tells the server the client does not support workspace folders, `null` that it supports them but has none open, and an array of `LspWorkspaceFolder` (`uri` and `name`, a new export) the folders open. Nothing breaks if you adopt none of it.

- **Where a test sends its own `initialize` request** through `send` only to add `workspaceFolders`, because the handshake could not carry them, pass them to `LspProcess.handshake` instead.

Check each shape against the installed `.d.ts`.
