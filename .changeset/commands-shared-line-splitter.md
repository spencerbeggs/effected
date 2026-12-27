---
"@effected/commands": patch
---

## Bug Fixes

- `Run.stream` given a `maxLineBytes` of `NaN` no longer runs with no line bound: the stream now dies with a `RangeError` defect. Pass a number, or `Infinity` to leave lines unbounded on purpose

## Refactoring

- `Run.stream` splits lines with `LineSplitter` from `@effected/source`
