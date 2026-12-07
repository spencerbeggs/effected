# inferred-any fixture

A two-package pnpm workspace, hand-written on 2026-12-06 for `__test__/e2e/inferred-any.e2e.test.ts` (#1593). `@fixture/a` exports `make()`, which returns `Hidden` from a module its entry point never exports. `@fixture/p` exports `made` and `remake()`, whose types are inferred from `make()` and cannot be named, so tsgo declares them `any`, and `deliberate`, annotated `any` in source.

The meta pass reports `made` and `remake` as `inferred-any-export` and leaves `deliberate` alone. Nothing is installed: the test copies it to a temporary directory and links `packages/p/node_modules/@fixture/a` by hand.
