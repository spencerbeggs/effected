---
id: "0066"
title: "npm: NpmReleaseAge.fromConfig is an Effect that fails on a malformed min-release-age, and the plain call is fromConfigResult"
kind: breaking
shows: typed
applies:
  "@effected/npm": ">=0.43.0"
detect: ["NpmReleaseAge\\.fromConfig([^A-Za-z0-9_]|$)", "min-release-age[[:space:]]*(\\[\\])?[[:space:]]*=", "(min_release_age|MIN_RELEASE_AGE)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `NpmReleaseAge.fromConfig(config)` returned the window. It is now an `Effect`, and `NpmReleaseAge.fromConfigResult(config)` returns a `Result`. Both fail with `NpmReleaseAgeError`, which carries `key` and `value`. Check them against the installed `.d.ts`.
- Use `yield* NpmReleaseAge.fromConfig(config)` in Effect code and `fromConfigResult` in plain code.
- Let the error stop the program or report it. Never recover from it to a window that is off: a `min-release-age` that is not a number of days, such as `7d`, read as off before and let every version past the wait, and npm refuses to install on it.
- Some valid values read differently now, as npm reads them. In an npmrc `true` or the bare key is 1 day, `null` leaves the file below in force, and one `min-release-age[]=7` line is 7. All of these read as off before. In an `npm_config_min_release_age` variable the words `true`, `false` and `null` are errors.
- A negative number was off and is now `days: Some(-1)`, which holds back only a version dated more than a day ahead. `0` was `days: Some(0)` and is now `None`, off.
- Read every `min-release-age` the search finds and correct one that is not a plain number of days.
