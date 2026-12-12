---
id: "0068"
title: "bundler: BundlerError.message, and the failure in issues.json, never quote a config dependency's hook replay output; messageWithOutput renders it on request"
kind: breaking
shows: behavioural
applies:
  "@effected/bundler": ">=0.13.0"
detect: ["BundlerError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-build-errors-withhold-hook-output"]
closes: [1678]
---

Manifest resolution in `@effected/bundler` runs a config dependency's hook replay, a subprocess, and its failure carries the child's output on its cause. `BundlerError.message` is now read along the cause chain only as far as that failure's own message, which names it without the output. The `failure` stamped in `issues.json` is the same message. The output stays on `cause`.

- **`BundlerError.messageWithOutput()`** renders the message followed by the tail of the output it withholds, cut to the last 2000 characters with the cut counted (`...[N chars truncated from head]...`). It returns the message alone when nothing is withheld.
- **The `effected.bundler.Bundler.build` span** ends with an empty token for the result and, for a failure, a `BundlerError` whose cause is a stand-in. The caller still receives the real result and the real error.

Check each match:

- **Code that read a hook replay's printed output from `bundlerError.message`** or from `issues.json`'s `failure` calls `bundlerError.messageWithOutput()` or reads `bundlerError.cause`.
- **A test that asserted the old message text** asserts on the new one or on `messageWithOutput()`.

Check each shape against the installed `.d.ts`.
