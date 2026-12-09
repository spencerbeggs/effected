---
"@effected/glob": minor
---

## Bug Fixes

### Brace expansion follows brace-expansion 5.1.4

The brace-expansion engine now follows brace-expansion 5.1.4. A group that cannot expand no longer makes the rest of the pattern literal: it is carried as literal text onto the next group, as in Bash. Patterns that matched only their own text before now match what Bash expands them to:

* `src/{a}{1..3}.ts` matches `src/{a}1.ts`, `src/{a}2.ts` and `src/{a}3.ts`. It matched only its own text before.
* `{a}..{1..2}}{x,y}` expands to 2 alternatives, not 4.

Matching on such patterns changes, and so do the answers built on expansion: `GlobPattern` matching, `hasMagic`, `enumerationRoots`, `alternativeCount` and `GlobSet`'s `literals` and `wildcards` classification. A pattern without a group that cannot expand is unaffected.
