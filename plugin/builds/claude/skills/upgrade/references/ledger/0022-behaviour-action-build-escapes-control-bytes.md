---
id: "0022"
title: "action build: raw control bytes in a bundle are written as escapes"
kind: behaviour
shows: behavioural
applies:
  "@effected/plugin": ">=0.19.3"
  "@effected/bundler": ">=0.15.5"
detect: ["BUNDLE_CONTROL_BYTES", "@effected/plugin>rolldown"]
exclude: ["*.md"]
closes: ["#1702"]
changesets: ["bundler-escape-control-bytes"]
---

- Rebuild every committed action bundle (`effected action build`) and commit the result. A control character other than tab, newline and CR in a string, an untagged template or a regular expression is now written as `\xNN`, so a bundle that held raw bytes changes.
- Remove a `rolldown` override that held `@effected/plugin`'s copy below 1.6 to avoid `BUNDLE_CONTROL_BYTES`, then refresh the lockfile.
- Remove a `BUNDLE_CONTROL_BYTES` entry from `[action.validation.allow]` and build again. Keep it only if the build still reports the code: what is left is a control byte in a kept comment or in a tagged template's text, which the build cannot escape.
- Check code that reads the `source` of a regular expression holding a control character: it matches the same text, and its `source` now spells the escape.
