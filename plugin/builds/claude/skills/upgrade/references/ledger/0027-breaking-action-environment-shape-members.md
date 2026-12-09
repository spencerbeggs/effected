---
id: "0027"
title: "github-actions: ActionEnvironmentShape gains all, pickGitHub and pickRunner"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["ActionEnvironmentShape", "ActionEnvironment\\.of\\(", "Layer\\.succeed\\( *ActionEnvironment"]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

`ActionEnvironmentShape` in `@effected/github-actions` has three more members: `all`, `pickGitHub` and `pickRunner`. An object literal typed as the shape, or passed to `ActionEnvironment.of` or `Layer.succeed(ActionEnvironment, ...)`, stops compiling until it supplies them.

For each match:

- **A hand-built double in a test.** Replace it with `ActionEnvironment.layerTest(overrides)` or `ActionEnvironment.makeTest(overrides)`, which supply every member from one set of variables so `get`, `github`, `runner` and the picks cannot disagree. To make a read fail, override the variable with `""` (unset) or with a value the context cannot decode (malformed): the members fail with the real `ActionEnvironmentError`.
- **A wrapper that forwards to the live service.** Spread the live shape and replace only what you change, so new members are forwarded.

A match that only names the type (a parameter or a return annotation) needs no change. Check each shape against the installed `.d.ts`.
