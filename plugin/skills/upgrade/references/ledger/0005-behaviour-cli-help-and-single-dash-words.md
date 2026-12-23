---
id: "0005"
title: "effect/cli: help shows defaults, and an unknown single-dash word is an error"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.2"
detect: ["(Flag|Argument)\\.withDefault", "HelpDoc\\.", "withDescription\\(.*[Dd]efault"]
exclude: ["*.md"]
---

- `--help` prints the value of a static `Flag.withDefault` or `Argument.withDefault`, as `(default: 3000)`, where an argument said `(optional)` (Effect-TS/effect#12086). Update help snapshots, and remove a default you wrote into a description by hand.
- A custom help formatter receives it as `defaultValue` on `HelpDoc.FlagDoc` and `HelpDoc.ArgDoc`.
- Positional `orElse` alternatives print as one group, such as `(<path> | <url>)`.
- `-verbose` fails as an unrecognized flag. It ran the version action, because it holds a `v`. A text argument such as `"- check"` reaches the command instead of printing help (#12152).
