---
id: "0035"
title: "github-actions: ToolInstaller writes temp files under RUNNER_TEMP, removes its downloads and refuses links out of an entry"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["\\.(download|provisionFile|extractTar|extractZip)\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: []
---

`ToolInstaller` in `@effected/github-actions` changed what it leaves on disk. Nothing fails to compile. Check each match:

- **Temporary files are under `RUNNER_TEMP`**, else the OS temp directory: a download's `effected-download-*` directory and a default extract destination. A test that looked for them in the OS temp directory on a seeded `RUNNER_TEMP` must look there instead.
- **A bare `download` removes its file on every ending but success.** A failed or timed-out attempt, a `sha256` mismatch and an interruption leave nothing. On success the file is still the caller's to remove.
- **`provisionFile` and `provisionArchive` remove their download however the call ends.** Code that read the downloaded file after a `provisionFile` call must download it itself.
- **Every cache entry directory is `0o755` off Windows.**
- **A binary must resolve inside its entry.** A cache hit whose binary is a symlink out of the entry is treated as foreign and reinstalled over, and an archive whose binary links out, or whose wrapper directory is a symlink, fails `layoutUnexpected`. In-tree links (Node's `bin/npm`) are kept.

Check each behaviour against the installed `.d.ts` TSDoc.
