---
id: "0064"
title: "npm: a min-release-age-exclude entry no longer exempts packages by negation or an extended pattern"
kind: security
shows: behavioural
applies:
  "@effected/npm": ">=0.42.2"
detect: ["NpmReleaseAge\\.(fromConfig|make)", "\\.admits\\(", "min-release-age-exclude", "(min_release_age_exclude|MIN_RELEASE_AGE_EXCLUDE)"]
exclude: ["*.md"]
---

Take the release. `NpmReleaseAge.admits` read a `min-release-age-exclude` entry as a full glob, so an entry such as `!foo` exempted every package except `foo` and let freshly published versions past the wait. An entry is now matched as npm matches it.

- A leading `!`, a leading `#` and the extended patterns `!(…)`, `?(…)`, `*(…)`, `+(…)` and `@(…)` are literal. `!foo` exempts nothing but a package literally named `!foo`. A plain name, `*`, `?`, `[…]` and braces match as before, and an entry also exempts the exact name it spells.
- Review every exclude entry, in each `.npmrc`, in the `npm_config_min_release_age_exclude` variable and in the `exclude` passed to `NpmReleaseAge.make`, for a leading `!` or `#` or an extended pattern. Those entries no longer exempt what they did.
- Replace one that was meant to exempt packages with the names themselves or a plain pattern: `@(a|b)` becomes the two entries `a` and `b`. Delete one that was meant to hold a package back. A package is held back unless an entry exempts it.
- If such an entry was in use, treat the versions `admits` let through while it was set as not having waited, and check them.
