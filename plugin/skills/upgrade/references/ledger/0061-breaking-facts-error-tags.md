---
id: "0061"
title: "facts: the error tags FactFailure and FactCycle are FactError and FactCycleError"
kind: breaking
shows: behavioural
applies:
  "@effected/facts": ">=0.3.0"
detect: ["(^|[^A-Za-z0-9_]|[\\\\]b)Fact(Failure|Cycle)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The `_tag` of a failed fact's error changed from `"FactFailure"` to `"FactError"`, and the `_tag` of a cycle error from `"FactCycle"` to `"FactCycleError"`.
- A stale tag is not always a compile error. A `catchTags` key or a `_tag` comparison on a value typed `unknown`, a tag inside a regular expression, or a tag matched in a test's expected text compiles and never matches again.
- Read every hit and replace the old name, in strings, object keys and regular expressions as well as in code. Leave a name of your own that only happens to be spelled this way.
