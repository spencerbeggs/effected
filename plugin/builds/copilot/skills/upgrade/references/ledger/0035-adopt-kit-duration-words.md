---
id: "0035"
title: "@effected/kit: DurationWords.format writes a duration in words without a CLI dependency"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.15.0"
  "@effected/cli-kit": ">=0.33.1"
detect: ["Fmt\\.durationWords", "Duration\\.to(Minutes|Seconds|Hours|Days)"]
closes: ["#1456"]
changesets: ["kit-duration-words", "cli-kit-duration-words-delegate"]
---

`DurationWords.format(input, { parts?, smallest? })` from `@effected/kit` is the formatter `Fmt.durationWords` was (see 0028), now in a package with no CLI dependency. In a library that must not depend on `@effected/cli-kit`, find a duration phrase built by hand from `Duration.toMinutes` (or `toSeconds`, `toHours`) and replace it. `Fmt.durationWords` is now the same function, so cli-kit callers change nothing; the one visible difference is that a `RangeError` for a bad option now starts `DurationWords.format:`, so update a test that pins that message.
