# CLAUDE.md: @effected/oauth

Sign-in for a program that acts for a person and cannot keep a secret: the authorization-code flow with PKCE, refresh, revocation, and one stored sign-in shared by several processes.

**Design doc:** `@../../okf/modules/oauth.md`. Load when: changing any behaviour. It holds the rules a request follows, the store's file format, the keychain programs' measured answers and the session's state tables. Why the keychain holds a key and not the tokens: `@../../okf/decisions/oauth-keychain-holds-a-key.md`.

## Dependencies and IO

`effect` is the only peer. The root and `./testing` reach `@effected/http`, `@effected/crypto` and `@effected/telemetry` alone, and no `node:` module. `./node` adds `@effected/files` and `@effected/commands`. `__test__/entrypoints.test.ts` pins that. `index.ts`, `node.ts` and `testing.ts` hold `export * as` lines alone; a module re-exports only what `src/internal/` declares for it.

## Rules that are load-bearing

- **A token request is sent once.** Everything goes through `send` in `src/internal/request.ts`: no caller's request step, no redirect, no trace header, a time limit and 64 KiB. Never add a retry.
- **`not_sent` means that the connection certainly never opened.** `src/internal/neverSent.ts` is a closed list. When in doubt it is `no_answer`: a wrong `not_sent` spends a refresh token twice and ends the person's sign-in.
- **No token, code, verifier, key or callback URL in an error, a log, a span or a process argument.** An error of a transport, a spawner or `Run` holds them, so none is kept as a cause. A span ends with its effect's result, so keep a span off an effect that answers a secret in the clear.
- **`Session` writes `pending` before it sends**, and every write or clear under the lock goes through the one rule on the clock in the design doc. Change the tables there together with the code.
- **The store never replaces a file it cannot read.** Only `clear` does. An encrypted file is never followed by a plain one.
- **The caller names the directory.** There is no default and no edge to `@effected/xdg`; the README shows `AppDirs`.
- **Some strings do not follow the module names, and stay as they are.** The span `effected.oauth.Session.refused` is the one of `replaceToken`. The reference keys `@effected/oauth/internal/{Platform,SystemRoot,LastPageMillis}` name no folder of their files, and the marks `@effected/oauth/{identity,callback-issuer,preflight}/1` are read by other installed copies. `__test__/surface.test.ts` pins the keys and marks.
- **Tests never touch the real keychain or open a browser.** `__test__/support/keychain.ts` answers for `security` and `secret-tool` as the measured table in the design doc says. `Platform` and `SystemRoot` in `src/node/internal/platform.ts` are references for a test to replace.

```bash
pnpm vitest run packages/oauth        # from the repo root
EFFECTED_TEST_DEPTH=full pnpm vitest run packages/oauth/__test__/Session.property.test.ts
pnpm build --filter @effected/oauth
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never `expect`), and assert no elapsed time. `__test__/integration/two-processes.test.ts` runs two real processes against one store.
