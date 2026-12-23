---
id: "0153"
title: "files: AtomicFile.write takes mode, for a file only its owner may read"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.17.0"
detect: ["0o600", "chmod(Sync)?\\(.*0o?600"]
exclude: ["*.md", "**/dist/**", "dist/**", "**/__test__/**"]
changesets: ["files-write-mode"]
---

- **Where a program writes a token, a key or a password and then calls `chmod`**, pass `{ mode: 0o600 }` to `AtomicFile.write` and delete the `chmod`. The bits are set before the first byte, so the content is never in a file with looser ones, and they apply to a file that exists as well.
- **Pass `links: "replace"` with it for a secret**, so that a link at the target is replaced and never written through.
- **`AtomicFile.update` takes no `mode`.** It keeps the bits that the file has.

Leave a `chmod` of an executable or of a directory as it is. Check the option against the installed `.d.ts`.
