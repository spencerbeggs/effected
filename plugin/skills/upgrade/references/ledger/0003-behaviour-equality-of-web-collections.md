---
id: "0003"
title: "effect: Equal.equals no longer calls distinct Headers, FormData, URLSearchParams or iterators equal"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.2"
detect: ["new (Headers|FormData|URLSearchParams)\\("]
exclude: ["*.md"]
---

`Equal.equals` answered `true` for any two `Headers`, `FormData` or `URLSearchParams`, whatever they held, and threw or answered `true` for generators and iterators (Effect-TS/effect#11742, #12017). It now compares:

- `Headers`, `FormData`, generators and iterators by reference. Two `Headers` with the same entries are not equal.
- `URLSearchParams` by its serialized string.
- An array hole as different from `undefined`.

A cache key, a `Data` value or an atom that holds one of these can now miss where it hit, or update where it stayed still. A hit on 4.2.1 may have been a wrong answer, so look for stale results that the bug hid. Convert to a plain record before you compare by content.
