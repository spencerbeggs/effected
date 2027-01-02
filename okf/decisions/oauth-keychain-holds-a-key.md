---
type: Decision
title: The system keychain holds a key, and a file holds the sign-in
description: "@effected/oauth keeps a stored sign-in in one private file and only a random key for it in the system keychain, rather than the tokens themselves in the keychain or a plain file alone, so that every layer uses one path, a save is one atomic file write and no token meets the keychain programs' limits."
status: draft
tags:
  - architecture
  - security
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1792
    title: "A public-client OAuth sign-in for CLIs and MCP servers"
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-12-23T00:00:00Z
  - id: store
    resource: ../../packages/oauth/src/node/TokenStore.ts
  - id: keychain
    resource: ../../packages/oauth/src/node/internal/keychain.ts
  - id: security-c
    resource: https://github.com/apple-oss-distributions/Security/blob/Security-61901.120.67/SecurityTool/macOS/security.c
    title: "Apple's published source of security: the interactive mode reads into a buffer of MAX_LINE_LEN, 4096"
  - id: readline-c
    resource: https://github.com/apple-oss-distributions/Security/blob/Security-61901.120.67/SecurityTool/macOS/readline.c
    title: "Apple's published source of security: readline returns once buffer_size - 1 characters are read"
generated:
  by: "claude-code/opus-5.6"
  at: 2027-01-02T18:17:46Z
x-okfit-integrity:
  generated:
    body: 76012d39fdffc4ea
---

# The system keychain holds a key, and a file holds the sign-in

## Context

[`@effected/oauth`](../modules/oauth.md) stores a person's sign-in where a CLI and an MCP server both use it.[^issue] Many issuers spend a refresh token on its first use, so each refresh replaces the stored record, and a record that is lost or cut short ends the sign-in. The keychain is reached through the system's own programs, `security` on macOS and `secret-tool` on Linux. `security -i`, which takes its input on stdin and so keeps a secret out of the process arguments, splits a line at 4,095 bytes: Apple's published source reads each command into a buffer of 4,096, and the rest of a longer line becomes the next command.[^security-c][^readline-c] An access token that is a JWT can be longer than that together with its refresh token.

## Decision

The tokens are in one file, which `AtomicFile.write` replaces whole with mode 0600. A file that is first made where the keychain works is encrypted with AES-256-GCM, and the keychain keeps nothing but its random 256-bit key.[^store][^keychain] The key is made once and does not change when the tokens do.

- The keychain is part of the first version, and `TokenStore.layer` falls back to a plain file where there is none. `layerKeychain` refuses instead.[^owner]
- The file says which form it has, and with `layer` later writes keep it. A plain file therefore stays plain where the keychain works, a new sign-in included, until `signOut` removes it or `layerKeychain` writes it.[^store] A key that cannot be read leaves an encrypted file `locked`. It is never replaced by a plain one.
- The caller names the directory. The package has no default and does not depend on [`xdg`](../modules/xdg.md); its README shows `AppDirs`.[^owner]

## Alternatives rejected

- **The tokens in the keychain.** They can exceed the limit of `security -i`. Every refresh would be a keychain write, which has no atomic replace, and a plain file would still be needed beside it for Linux without a desktop, for Windows and for ssh, so a sign-in could be in two places at once.
- **A plain file alone.** Its permissions keep other people out, but a backup or a synced folder holds usable tokens.
- **A native keychain module.** It would put a compiled dependency under a library whose only peer is `effect`.
- **A default directory in the package.** Two programs that should share a sign-in may see different environments, and only the application knows which directory they have in common.

## Consequences

- A copy of the encrypted file alone is useless without the key. A copy that also holds the keychain, such as a backup of the whole home directory, is only as safe as the keychain's own password. Another program of the same person can still read both, since macOS trusts the program that made the item, which is `security` itself.
- The key belongs to the directory, so a file that is moved to another one is `locked`.
- Windows has no keychain here. The person's profile protects a plain file.
- The keychain programs' answers were measured on real systems, and the test double follows that table. A locked macOS keychain, ssh and a sandbox were not tried.

[^issue]: <https://github.com/spencerbeggs/effected/issues/1792>
[^owner]: conversation with the repository owner
[^store]: `packages/oauth/src/node/TokenStore.ts`
[^keychain]: `packages/oauth/src/node/internal/keychain.ts`
[^security-c]: <https://github.com/apple-oss-distributions/Security/blob/Security-61901.120.67/SecurityTool/macOS/security.c>
[^readline-c]: <https://github.com/apple-oss-distributions/Security/blob/Security-61901.120.67/SecurityTool/macOS/readline.c>
