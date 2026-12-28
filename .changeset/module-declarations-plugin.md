---
"@effected/plugin": patch
---

## Features

- The bundled `effected package build` accepts the `declarations` and `pureCalls` keys under `[package.build]`, and builds wildcard exports such as `"./*": "./src/*.ts"`. With no new key set and no wildcard export, build output is unchanged
