---
id: "0083"
title: "@effected/kit: ErrorText renders a Cause by its reasons, an Exit like its Cause or as succeeded, and a message-less tagged error as its _tag, and cli-kit's Fmt follows"
kind: breaking
shows: behavioural
applies:
  "@effected/kit": ">=0.16.0"
  "@effected/cli-kit": ">=0.34.1"
detect: ["ErrorText\\.(describe|of)", "Fmt\\.(describe|errorText)"]
changesets: ["kit-error-text-causes", "breaking-floor-effected-mcp-kit"]
---

`ErrorText.describe` and `ErrorText.of` render three more shapes, and `@effected/cli-kit`'s `Fmt.describe` and `Fmt.errorText` delegate to them, so their text changes the same way. The types are unchanged, so the compiler sees nothing.

- A `Cause` renders by its reasons in order, joined by a semicolon and a space: a failure as its error's text, a defect as the defect's text, an interruption as `interrupted`, an empty cause as `[empty cause]`. `Cause.die(new Error("boom"))` was its JSON, `{"_id":"Cause","reasons":[{"_tag":"Die","defect":{}}]}`, and is now `boom`.
- An `Exit` failure renders exactly like its `Cause`. A success renders `succeeded`, or `succeeded: <value>`: `Exit.succeed(3)` was `{"_id":"Exit","_tag":"Success","value":3}` and is now `succeeded: 3`.
- A tagged error declared with no message (`Data.TaggedError`, `Schema.TaggedError`) renders as its `_tag` instead of `""`.

Find tests and snapshots that pinned the old JSON or an empty string for one of these, and update them. Find code that unpacked a `Cause` or `Exit` (`Cause.pretty`, `Cause.squash`, a `reasons` walk) only to get text for `ErrorText`, and pass the value directly. Find code that checked `ErrorText.of(e) === ""` to detect a message-less error, which now gets the tag. This release raises the `@effected/kit` peer floor of `@effected/mcp-kit`: move them in one install.

Check the rules against the installed `ErrorText.describe` TSDoc.
