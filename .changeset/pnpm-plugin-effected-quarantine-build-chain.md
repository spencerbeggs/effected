---
"@effected/pnpm-plugin-effected": patch
---

## Bug Fixes

* `minimumReleaseAgeExclude` no longer exempts the build chain the catalog serves as a caret range: `tsdown`, `@tsdown/*`, `rolldown`, `rolldown-plugin-dts`, `@rsbuild/*`, `@microsoft/api-extractor`, `tsx`, `@types/node`, `@types/react`, `@types/react-dom`, `react`, `react-dom` and `ink`. Exempt, a fresh resolve took a release only hours old, and the install then refused that release's new transitive dependency, which no exemption covered. `rolldown-plugin-dts` 0.30.4 pulled `yuku` 0.30.0 that way. Under your `minimumReleaseAge`, a fresh resolve now falls back to the newest release past the window. The kit (`@effected/*`), the exactly pinned `effect`, `@effect/*` and `typescript`, and the satellites published with their parents stay exempt.
