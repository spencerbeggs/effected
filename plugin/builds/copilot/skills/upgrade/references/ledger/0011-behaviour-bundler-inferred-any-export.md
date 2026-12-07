---
id: "0011"
title: "bundler: an export the declaration pass typed any fails a CI build (inferred-any-export)"
kind: behaviour
shows: behavioural
applies:
  "@effected/bundler": ">=0.12.0"
  "@effected/cli": ">=0.38.1"
detect: ["effected package build"]
exclude: ["*.md"]
changesets: ["bundler-action-build-report"]
closes: [1593]
---

`effected package build` now reports an exported declaration typed `any` where your source wrote none, as `inferred-any-export`. The declaration pass writes `any` silently when it cannot name an export's inferred type: a type from a package your source does not import, or a sibling's unexported return type. Locally it is a warning tagged `ciFatal`; under CI it is an error and the build fails.

After the upgrade, build every package locally and read `dist/prod/issues.json` for `inferred-any-export`. For each hit, give the named export an explicit type annotation built from types your package can reach. When the `any` is deliberate, annotate it `any` in source, which the check leaves alone. If you must keep an inferred one, add a `suppressWarnings` rule with `messageId = "inferred-any-export"` to the package's `effected.toml`. An explicit `any` in source is never reported.
