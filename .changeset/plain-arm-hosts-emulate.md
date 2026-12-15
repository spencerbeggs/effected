---
"@effected/runtimes": minor
---

## Features

### An arm64 host with no native build answers the x64 build

On an arm64 Windows or macOS host, a release with no native arm64 build now answers its x64 build with `emulated: true` instead of failing with `UnsupportedHostError`. Windows 11 on ARM runs x64 programs under emulation and macOS on Apple silicon runs them under Rosetta 2. The rule is the same for every runtime: Windows on ARM before Node.js `19.9.0`, Bun `1.3.10` and Deno `2.6.8`, and Apple silicon before Deno `1.6.0`.

The answer's new optional `emulated` field is present and `true` only on such a build, and absent on every native answer, never `false`. A caller that must not run emulated checks the field and refuses; the x64 build runs slower, Windows 10 on ARM cannot run it, and a Mac needs Rosetta installed.

Linux on ARM has no emulation layer, so a missing native build there is still `UnsupportedHostError`, as is a host whose x64 build is missing too (Bun on Windows before `1.1.0`). A caller that handled `UnsupportedHostError` to ask for `arch: "x64"` itself no longer needs to for these hosts.
