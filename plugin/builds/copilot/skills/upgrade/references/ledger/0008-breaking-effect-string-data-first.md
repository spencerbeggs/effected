---
id: "0008"
title: "effect: String helpers gained data-first forms, so point-free callbacks can stop compiling"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["\\((String|Str)\\.(replace|replaceAll|slice|substring|includes|startsWith|endsWith|indexOf|lastIndexOf|localeCompare|match|matchAll|padStart|padEnd|repeat)\\)"]
---

`String.replace`, `replaceAll`, `slice`, `substring`, `includes`, `startsWith`, `endsWith`, `indexOf`, `lastIndexOf`, `localeCompare`, `match`, `matchAll`, `padStart`, `padEnd` and `repeat` now also take a data-first form. Passed point-free as a callback (`counts.map(String.repeat)`), such a helper can be called data-first with the array's arguments, or fail to compile.

- Find each of these helpers passed as a callback and wrap it in a unary arrow: `counts.map((n) => String.repeat(n))`.
- `String.indexOf` and `String.lastIndexOf` take an optional `position`.

Check the overloads in the installed `effect/String` `.d.ts`.
