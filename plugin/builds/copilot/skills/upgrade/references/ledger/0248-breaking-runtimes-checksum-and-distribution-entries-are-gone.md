---
id: "0248"
title: "runtimes: the ./checksum and ./distribution entries are gone, and RuntimeChecksum and RuntimeDistribution are on the root and on subpaths of their own"
kind: breaking
shows: typed
applies:
  "@effected/runtimes": ">=0.27.0"
detect: ["@effected/runtimes/(checksum|distribution)([^A-Za-z0-9_-]|$)"]
exclude: ["*.md"]
---

- `@effected/runtimes/checksum` and `@effected/runtimes/distribution` no longer resolve, and there is no alias for either. The typecheck, the bundler and Node each fail on the import (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- Import the namespaces `RuntimeChecksum` and `RuntimeDistribution` from `@effected/runtimes`. Or import the functions from a module's own subpath: `import { sha256 } from "@effected/runtimes/RuntimeChecksum"`, `import { resolve } from "@effected/runtimes/RuntimeDistribution"`. Check the names against the installed `.d.ts`.
- Most names the two entries exported have changed too. Entry 0249 has the table: `RuntimeHost.fromRunner` is now `RuntimeDistribution.hostFromRunner`, for one.
- The URLs, archive layouts and digests the two answer are unchanged, and so are their errors' tags and messages.
- A bundler leaves the resolvers and their release snapshots out of a program that imports the root and uses only these two modules. Code that runs unbundled loads them with the root, so it imports the two subpaths, which reach no resolver.
- No pattern finds a specifier put together at run time, or a path alias that maps to `checksum.js` or `distribution.js` inside the package. Search for `runtimes` in the build and test configuration too.
- No other package of the kit re-exports these names.
