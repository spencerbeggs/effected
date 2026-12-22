---
id: "0144"
title: "files: a confined read or write checks that the file it opened is the one at its path"
kind: behaviour
shows: behavioural
applies:
  "@effected/files": ">=0.16.0"
detect: ["confineTo"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["files-confined-opened-file"]
---

- **Where a confined call runs on a filesystem that reports no inode numbers**, it is now refused at once with the reason `changed`. Look for a test double or a custom `FileSystem` whose `stat` leaves out `ino` or `dev`, and use `@effected/memfs` there.
- **Where a caller retries or reports a confined read refused as `changed`**, expect it less often: a file replaced once during the read is read again and answers the new content. A confined write never tries again.
- **Where you tell a link to nothing from a missing file with a second `readLink`**, read `danglingLink` on `AtomicFileReadError` or `AtomicFileBytesError` instead.
- **Where you call `AtomicFile.checkConfined` for a file whose directory you have not made yet**, pass `missingParents: true`.

Check each shape against the installed `.d.ts`.
