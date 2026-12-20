---
"@effected/glob": patch
---

## Bug Fixes

Brace expansion follows brace-expansion 5.1.6, the release minimatch now resolves, so patterns answer as the oracle does again:

* A sequence nested in a group that is neither a comma set nor a sequence now expands, and the group keeps its braces: `{a{1..2}}` expands to `{a1}` and `{a2}`, and `x{a{1..2}b}y` to `x{a1b}y` and `x{a2b}y`. Before, such a pattern stayed literal and matched only its own text. A group whose body has a top-level `..` stays literal, as `{{1..2}..3}` does, and so does a nested sequence after a `$`
* A sequence endpoint or increment may carry a `+`: `{+1..3}` expands to `1`, `2` and `3` instead of staying literal
* The 4,000,000-character expansion bound counts a result's length once unescaped, so a pattern full of escaped braces, commas or periods (each a single output character) no longer fails `ExpansionBudgetExceeded` far below the bound
* A nested sequence more than 256 levels deep fails typed with `NestingDepthExceeded`, as other nesting past that depth already does
