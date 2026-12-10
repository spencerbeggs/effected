---
id: "0040"
title: "github-actions + github-commands: Checkout.show, Action.layerStepDebug, runnerInputsStrict, CommandNeutralizer.quote and TestOidcRunner additions"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.42.0"
  "@effected/github-commands": ">=0.11.0"
detect: ["[\"'`]GitCommandError[\"'`] \\? [a-zA-Z_.]+\\.display", "References\\.MinimumLogLevel, [\"'`]Debug[\"'`]", "ActionManifest\\.diff\\([^)]*Object\\.keys", "##.{0,3}u005b", "ACTIONS_ID_TOKEN_REQUEST_URL"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives", "plain-names-quote-clearly"]
closes: [1639, 1640, 1641, 1644, 1652]
---

Several additions replace code an action or its tests tend to write by hand. Nothing breaks if you adopt none of them.

- **`Checkout.show(error)`.** Where code prints a checkout failure by choosing a `GitCommandError`'s `display` and every other member's `message`, call `show`: one line for any member, the token scrubbed, and neutralized so the runner reads no workflow command in it. In a job summary wrap it in `GitHubMarkdown.code` or `GitHubMarkdown.text`, since it is still Markdown there.
- **`Action.layerStepDebug`.** Where a test provides `Layer.succeed(References.MinimumLogLevel, "Debug")` to run a program as under step debugging, provide this instead: it is the layer `Action.run` itself provides under `RUNNER_DEBUG=1`.
- **`ActionManifest.runnerInputsStrict(manifest, supplied)`.** Where a test helper runs `ActionManifest.diff` over the supplied names and throws before calling `runnerInputs`, call this: a `Result` failing `ActionManifestUndeclaredInputsError` (with `names`). `Result.getOrThrow` throws it.
- **`CommandNeutralizer.quote(name)`**, re-exported from `@effected/github-actions` beside `text`. Where code shows an untrusted name exactly by `JSON.stringify` plus its own escape set for invisible characters and a `##[` respelling, call `quote`. In a summary or comment use `GitHubMarkdown.code(CommandNeutralizer.quote(name))`. Import `CommandNeutralizer` from `@effected/github-actions` where the action already imports from there.
- **`TestOidcRunner`.** Where a test rebuilds the token URL for its own server, call `envFor(origin)`; where it wraps `handle` to keep minted tokens, read `tokens()`; where it runs a retry test under `it.live` because signing takes real time, pass `presign: [...audiences]` to `make` and stay on `TestClock`.

Check each shape against the installed `.d.ts`.
