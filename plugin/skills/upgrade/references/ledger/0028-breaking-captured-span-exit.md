---
id: "0028"
title: "plugin testing: a captured span carries its exit"
kind: breaking
shows: typed
applies:
  "@effected/plugin": ">=0.20.0"
detect: ["CapturedSpan", "SpanCapture"]
exclude: ["*.md"]
closes: ["#1809"]
changesets: ["plugin-captured-span-exit"]
---

- Add `exit` to every hand-built `CapturedSpan` (`Option.none()` for a span still open); the compiler names each one.
- Adopt it: replace a hand-written tracer that existed only to read what a span ended with by `SpanCapture.run` and the span's `exit`, and assert a secret is absent from it. The effect-testing skill's span-exits page has the form.
