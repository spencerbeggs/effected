---
"@effected/workspaces": minor
---

## Breaking Changes

### A `forbidTokens` entry that can never match is refused

A `{ forbidTokens }` entry never matches inside a string literal, a comment, template text or a regex body, so an entry that holds a quote, a backtick or a comment opener (`//`, `/*`), or is empty, matched nothing and let a rule that checks nothing read as green. `SourceBoundary.check` now throws a `BoundaryRuleError` for such an entry before it checks anything, and `SourceBoundary.scan` fails with it before it reads a file. Its `rule`, `entry` and `reason` (`quoted`, `comment` or `empty`) name the entry and why, and its message points an import specifier at `{ forbidImports }`, the rule that sees it.

**Migration:** a scan that passes today with such an entry starts failing. Remove the entry, or for a module specifier use `{ forbidImports }`. The error is exported from `@effected/workspaces/testing`, and `scan`'s error channel includes it.

### A relative import specifier is matched as it lands

`{ forbidImports }` now folds the `.` and `..` segments of a relative specifier before matching, so `./../x` is matched as `../x` and `"./*"` does not admit it. A specifier that is not relative is matched as written.

**Migration:** a rule that listed a relative entry and relied on the unfolded text may report new offences, or stop reporting an import it matched by accident. Re-run the scan and read the changed offences.

### `SourceScan` carries `roots`

`SourceScan` gains a required `roots` field and an `emptyRoots` getter, `Offence.rule` and `OffenceRule` gain `"allowImports"`. Code that builds a `SourceScan` itself, or switches exhaustively over `OffenceRule`, must handle them.

## Features

### `allowImports`, the inverse of `forbidImports`

`{ allowImports }` reports every import whose specifier matches no entry, matched as `forbidImports` matches (equal to the entry, a subpath of it, or the text before a trailing `*`). `{ allowImports: ["effect", "./*"] }` lets a folder import only `effect`, its subpaths and the files beside it; add `"../*"` to reach a parent, which also reaches out of the folder. Offences name the rule `"allowImports"`.

### Import forms

`{ forbidImports }` and `{ allowImports }` take `forms`, the `ImportForm`s they apply to, and ignore imports of any other form. `"static"` is a declaration (`import ... from`, `import "x"`, `export ... from`, `import m = require("x")`); `"dynamic"` is an `import("x")` call with a literal argument, a type-position `typeof import("x")` included; `"require"` is any other `require("x")` call. Omitted, a rule applies to every form.

```ts
import type { BoundaryRule } from "@effected/workspaces/testing";

// ./telemetry.js may load only through a dynamic import().
const rule: BoundaryRule = { forbidImports: ["./telemetry.js"], forms: ["static"] };
```

### Scanning several roots

`ScanOptions.roots` scans directories instead of the whole of `root`, each relative to `root` or absolute, such as every workspace member's `src`. Files keep their path from `root` (`packages/a/src/index.ts`), so one glob in `allow` or `allowRules` can name a file under any of them, and a file two roots reach is checked once. A missing root fails the scan. `SourceScan.roots` is a `ScannedRoot` (`root`, `fileCount`) per root, and `SourceScan.emptyRoots` lists the roots that held no source file: assert it is `[]` so a root that names an empty directory cannot pass vacuously.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { SourceBoundary } from "@effected/workspaces/testing";
import { Effect } from "effect";

// No member but packages/cli imports the telemetry module.
const scan = SourceBoundary.scan({
  root: "/repo",
  roots: ["packages/cli/src", "packages/engine/src", "packages/mcp/src"],
  rules: [{ forbidImports: ["@acme/telemetry"] }],
  allow: ["packages/cli/src/**"],
}).pipe(Effect.provide(NodeServices.layer));
```

## Documentation

* `SourceBoundary` documents that a `{ forbidTokens }` entry matches an object-literal key and a type member, where the `"process"` rule does not
