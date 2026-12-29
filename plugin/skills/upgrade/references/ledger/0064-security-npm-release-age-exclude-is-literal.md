---
id: "0064"
title: "npm: a min-release-age-exclude entry no longer exempts packages by negation, an extended pattern or a backslash, or after npm would have dropped it"
kind: security
shows: behavioural
applies:
  "@effected/npm": ">=0.43.0"
detect: ["NpmReleaseAge", "min-release-age-exclude", "(min_release_age_exclude|MIN_RELEASE_AGE_EXCLUDE)"]
exclude: ["*.md"]
---

Take the release. `NpmReleaseAge.admits` read a `min-release-age-exclude` entry as a full glob, so an entry such as `!foo` exempted every package except `foo` and let freshly published versions past the wait. The options npm sets for this list now apply.

- A leading `!`, a leading `#` and the extended patterns `!(…)`, `?(…)`, `*(…)`, `+(…)` and `@(…)` are literal. `!foo` exempts nothing but a package literally named `!foo`. A plain name, `*`, `?`, `[…]` and braces match as before, and an entry also exempts the exact name it spells.
- An entry holding a backslash exempts only the name it spells. `*\-cli` exempted `x-cli`, which npm holds back. `foo\-*` no longer exempts `foo-x`, which npm does exempt: write `foo-*`.
- An exclude line that a later line replaced is dropped, as npm drops it: `=*`, then `=a`, then `[]=c` reads as `a` and `c`, without the `*`.
- A double-quoted list that is not valid JSON, such as `"*,\#x"`, keeps its quotes, as in npm. Its first and last entries carry a quote and match no package.
- Review every exclude entry, in each `.npmrc`, in the `npm_config_min_release_age_exclude` variable and in the `exclude` passed to `NpmReleaseAge.make`, for a leading `!` or `#`, an extended pattern or a backslash. Those entries no longer exempt what they did.
- Replace one that was meant to exempt packages with the names themselves or a plain pattern: `@(a|b)` becomes the two entries `a` and `b`. Delete one that was meant to hold a package back. A package is held back unless an entry exempts it.
- If such an entry was in use, treat the versions `admits` let through while it was set as not having waited, and check them.
