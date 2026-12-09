---
id: "0021"
title: "glob: a brace group that cannot expand no longer makes the rest of the pattern literal"
kind: behaviour
shows: behavioural
applies:
  "@effected/glob": ">=0.26.0"
detect: ["\\{[^{}\"`' ]*\\}\\{[^{}\"`' ]*\\.\\."]
exclude: ["*.md", "*.tsx", "*.jsx"]
changesets: ["brave-braces-expand-right", "breaking-floor-effected-app", "breaking-floor-effected-cli-kit", "breaking-floor-effected-config-file", "breaking-floor-effected-lockfiles", "breaking-floor-effected-tsconfig-json", "breaking-floor-effected-walker", "breaking-floor-effected-xdg"]
closes: []
---

`@effected/glob` expands braces as bash and minimatch do. A group that cannot expand (one element, no comma and no range, such as `{a}`) used to turn the whole rest of the pattern literal. It is now kept as text and the groups after it still expand:

| Pattern | Matched before | Matches now |
| --- | --- | --- |
| `src/{a}{1..3}.ts` | only the text `src/{a}{1..3}.ts` | `src/{a}1.ts`, `src/{a}2.ts`, `src/{a}3.ts` |
| `{a},{b}{1..2}` | only its own text | `{a},{b}1`, `{a},{b}2` |
| `{a}..{1..2}}{x,y}` | four alternatives | `{a}..{1..2}}x`, `{a}..{1..2}}y` |

Nothing fails to compile. A match is a pattern with a group directly before a range group; also search the repository's glob patterns by eye for a one-element group (`{a}`) anywhere before a group that expands. For each, decide which reading the pattern was written for: if it meant the expansion, it now works and any workaround can go; if it meant the literal text, escape the braces. `GlobPattern` matching, `hasMagic`, `enumerationRoots` and `alternativeCount` change on such patterns, and so does which side of `GlobSet`'s `literals` and `wildcards` they fall on.

The packages that peer `@effected/glob` (`app`, `cli-kit`, `config-file`, `lockfiles`, `tsconfig-json`, `walker`, `xdg`) each take a release that requires this one and change nothing else. Patterns handed to them (a workspace glob, a walker include) follow the same rule.
