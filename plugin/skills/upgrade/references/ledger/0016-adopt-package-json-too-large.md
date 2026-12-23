---
id: "0016"
title: "package-json: PackageJsonReadError says when a file was too large"
kind: adopt
shows: none
applies:
  "@effected/package-json": ">=0.37.0"
detect: ["BadResource", "PackageJsonReadError"]
exclude: ["*.md"]
closes: ["#1791"]
changesets: ["package-json-read-error-max-bytes"]
---

Replace a check of the `cause` for a `PlatformError` tagged `BadResource` with `error.maxBytes !== undefined`. Only a file over the bound sets it.
