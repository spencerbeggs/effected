# declarations-modules fixture

One package, hand-written on 2026-12-27 for `__test__/e2e/declarations-modules.e2e.test.ts` (#1780, #1825). `Vault` has a private member, so TypeScript treats two declarations of it as two types. The index exports `Vault`, `./testing` returns one, and `./node` exports `peek`, which lives in the same module and which no other entry uses.

A rollup build declares `Vault` once per entry, so a consumer cannot pass `fakeVault()` where the root's `Vault` is expected. A `declarations = "modules"` build declares it once. Nothing is installed: the test copies the fixture to a temporary directory.
