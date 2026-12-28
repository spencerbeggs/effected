---
type: Measurement
title: Converting @effected/files to modules cut its one-member bundle from 34.5 KB to 10.1 KB under rolldown, left the esbuild root import at 36 KB, and did not slow its build
description: "Measured 2026-12-28, base 66a199a7c against the converted package: a consumer of AtomicFile.write went from 34,515 to 10,143 minified bytes under rolldown and, by subpath, from 35,708 to 10,808 under esbuild, while the esbuild root import rose to 36,225 because esbuild keeps every member of a namespace reached through export * as; a direct build stayed between 3.1 and 3.4 s warm on both sides."
status: stable
stale_after: 2027-06-28T00:00:00Z
tags:
  - bundle
  - performance
sources:
  - id: local-probe
    resource: local bundle budgets, package builds and a three-file esbuild and rolldown fixture, one machine
    last_modified: 2026-12-28T00:00:00Z
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T23:03:05Z
x-okfit-integrity:
  generated:
    body: b4cbb2d96ea1c040
---

# Converting @effected/files to modules cut its one-member bundle from 34.5 KB to 10.1 KB under rolldown, left the esbuild root import at 36 KB, and did not slow its build

## Inputs

`@effected/files` at two commits. The base, `66a199a7c`, publishes one entry, the package root, with `AtomicFile` as a class of statics beside a flat list of types and errors. The converted package publishes the root and three modules, each a file of plain exports ([the module shape](../conventions/module-shape.md)). Node 26.15.0, esbuild 0.28.2, rolldown 1.6.0, one 14-core Mac, measured 2026-12-28.[^local-probe]

## Method

Bundle sizes come from `pnpm bundle:budgets`, run in a worktree at each commit. It bundles a consumer of one member against the built package, minified, with `effect` external.[^bundle-budgets] The budgets it is held to are in `lib/configs/bundle-budgets.json`.[^budgets]

Build time is the wall time of `pnpm run build` in `packages/files`, which runs `effected package build` directly, without turbo or its cache, timed with `/usr/bin/time -p`. Base and converted builds were interleaved. Runs 1 to 3 ran the base first, and the base's run 1 was the first build in a freshly installed worktree. Runs 4 to 6 ran the converted package first, and each followed an untimed build of the same side. The machine was loaded throughout, at load averages of 14 to 23.

## Results

Minified bytes.

| Consumer | Bundler | Base | Converted | Budget |
| --- | --- | --- | --- | --- |
| `AtomicFile.write` from `@effected/files` | rolldown | 34,515 | 10,143 | 11,000 |
| `AtomicFile.write` from `@effected/files` | esbuild | 35,708 | 36,225 | 37,000 |
| `write` from `@effected/files/AtomicFile` | rolldown | no subpath | 10,143 | 11,000 |
| `write` from `@effected/files/AtomicFile` | esbuild | no subpath | 10,808 | 11,500 |

Wall seconds of one build, with the builder's own total in brackets.

| Run | Base | Converted |
| --- | --- | --- |
| 1 | 10.14 (3.2) | 4.35 (2.9) |
| 2 | 3.58 (2.5) | 3.50 (2.4) |
| 3 | 3.33 (2.3) | 3.36 (2.4) |
| 4 | 3.14 (2.2) | 3.10 (2.1) |
| 5 | 3.09 (2.2) | 3.15 (2.2) |
| 6 | 3.14 (2.2) | 3.35 (2.3) |

The published npm group went from 335.6 kB to 332.2 kB (107.7 to 107.4 kB gzipped). Both builds reported no error, no warning and 28 suppressed diagnostics. None of the converted build's suppressed diagnostics is about a re-export: all of them name the `_base` symbol of a class factory.

### Why the esbuild root import does not shrink

esbuild keeps every member of a namespace that it reaches through `export * as` in an index, and drops the unused ones when the consumer imports the module itself. Rolldown drops them either way. In the real package the esbuild bundle of the root consumer of `AtomicFile.write` carries all eleven `AtomicFile` span names and all 13 of its error names, and the subpath bundle carries only `write`'s span and error.

The reproduction is three files in an empty directory `ns/`, with `package.json` set to `{"sideEffects": false, "type":"module"}`:

```js
// m.js
export const a = () => "MARK_A";
export const b = () => "MARK_B";
// index.js
export * as M from "./m.js";
// named.js
import { M } from "./index.js";
globalThis.keep = M.a;
// star.js
import * as M from "./m.js";
globalThis.keep = M.a;
```

and a script `nsprobe.mjs` outside it, run as `node nsprobe.mjs <repo root> <ns directory>`:

```js
import { createRequire } from "node:module";
const require = createRequire(process.argv[2] + "/package.json");
const esbuild = require("esbuild");
console.log("esbuild", esbuild.version);
for (const entry of ["named.js", "star.js"]) {
  const r = await esbuild.build({ entryPoints: [process.argv[3] + "/" + entry], bundle: true, format: "esm", minify: true, write: false });
  console.log(entry, r.outputFiles[0].text.includes("MARK_B") ? "keeps unused b" : "drops unused b");
}
```

It printed:[^local-probe]

```text
esbuild 0.28.2
named.js keeps unused b
star.js drops unused b
```

The same fixture bundled with rolldown 1.6.0 and `minify: true` drops the unused `b` from both entries. Rollup was not measured.

## What it rules in or out

The build bar holds: with every module an entry, the converted package builds no slower than the base, and the differences are smaller than the spread between runs of one side. Run 1 of the base is a cold first build and supports no comparison.

For bundle size, the conversion gives rolldown consumers the saving from either import, and esbuild consumers only from the module subpath. An esbuild consumer that imports from the root ships the whole namespace of every module it touches. That is an accepted trade, and the budgets record it: `absent` is listed per bundler, and the root entry lists it for rolldown alone. A conversion therefore documents the subpath as the import for esbuild consumers ([the runbook](../runbooks/convert-a-package.md)). This is one small package, so it says nothing about how much a larger one saves.

[^local-probe]: A local run of the budgets, the timed builds and the two fixture bundles, 2026-12-28.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header.
[^budgets]: `lib/configs/bundle-budgets.json`: the two `@effected/files` entries.
