# @effected/npm

Effect contracts for resolving the `catalog:` and `workspace:` specifiers pnpm
and bun share, the kit's shared dependency vocabulary, and the registry, tarball and publish
services over them. They do IO through core contracts, deliberately, so the package
is not IO-free. Never take an external runtime dependency.

## Knowledge bundle

Everything durable about this package lives in `okf/`, not here. Start at
`okf/index.md`, then load what the task needs:

- Package design (purpose, dependency posture, module layout, every surface and the
  reasoning behind its shape, consumers and implementers, testing, build) →
  `okf/modules/npm.md` — Load when: changing a contract shape, `Manifest`, a
  vocabulary module, `NpmReleaseAge` (a malformed `min-release-age` is an
  error and a doubtful exclude entry holds its package back; the gate fails
  closed), or any of `NpmRegistry`, `PackageTarball`,
  `RegistryCredential`, `PackagePublish`, `NpmExecutor`, `RegistryKind`, or
  `NpmConfig` (npmrc resolution; a credential never goes to another host, and one in a recognized form is `Redacted`, while the forms that stay plain are listed in `okf/modules/npm.md`; `fromSourcesResult`'s `npmEnvironment: false` is the seam `@effected/pnpm`'s `PnpmNpmConfig` builds on).
- The dependency guardrail (pure vocabulary never reaches IO; `index.ts` exports
  individually; the escalation answer is a split, never an external dependency) →
  `okf/decisions/npm-tier-guardrail.md`,
  `okf/conventions/dependency-policy.md` — Load when: adding any dependency
  or import to a service or vocabulary module, or touching
  `__test__/reachability.test.ts` (do not weaken it).
- Why the contracts live here, not beside their implementer →
  `okf/decisions/contract-inversion-default.md`; why `CatalogAssemblyError`
  is not in a shared errors package →
  `okf/decisions/no-shared-errors-package.md`.
- `CorepackIntegrityHash` is shared by identity, and only a runtime identity
  assertion can see a re-fork →
  `okf/invariants/corepack-integrity-hash-shared-by-identity.md` — Load
  when: touching `IntegrityHash.ts`, `PackageManagerPin.integrity`, or the
  matching `@effected/package-json` field. Its SRI sibling,
  `SriIntegrityHash`, is consumed the same way by `@effected/workspaces`'
  `ConfigDependencySpec` → the vocabulary section of `okf/modules/npm.md`.
- Traps → `okf/gotchas/npm-renamed-field-silent-spread-drop.md`
  (`RegistryTarget.token` is a `never` tripwire — never alias or delete it
  early), `okf/gotchas/npm-12-pack-json-is-keyed-by-name.md` (`pack --json`
  is an array on npm 11 and a name-keyed object on npm 12),
  `okf/gotchas/action-macos-npm-cache.md` (why `withCacheDir` exists),
  `okf/gotchas/npm-oidc-auth-path-is-verbose-only.md` (why `publishTarball`
  runs at `--loglevel=silly` and `PublishOutcome.auth` is read from stderr)
  — Load when: a publish or pack fails on a runner, or a caller loses auth.
- Known edge → `okf/limitations/npm-no-packument-caching.md`.
- The `./node` entry (`src/node.ts`) is the only module graph that reaches
  `@effect/platform-node`, an optional peer: `NpmHttpClient.layer` applies
  `NpmConfig`'s proxy and TLS settings through a per-origin undici dispatcher
  (`src/internal/originDispatcher.ts`, undici from
  `@effect/platform-node/Undici`, never a direct `undici` edge). The root
  stays runtime-neutral, pinned by `__test__/entrypoints.test.ts` — do not
  import either module from anything `index.ts` reaches. Its tests run real
  `node:https` servers over certificates the `openssl` CLI generates into a
  temporary directory at test time (never commit PEM or key fixtures: they
  trip secret scanning), so they read files through the real
  `NodeFileSystem`; tests with no handshake use `@effected/memfs`. That
  `./node` names the root's own `NpmConfig` is pinned by
  `__test__/node-declarations.test.ts`, which reads the built declarations
  (the root `vitest.setup.ts` builds this package first).
- Package-manager support window (which npm majors `PackagePublish` must
  decode) → `okf/conventions/package-manager-support-policy.md`.
- Kit-wide standards this package is bound by →
  `okf/conventions/no-barrel-re-exports.md` (only `src/index.ts`
  re-exports; grouped statics are a class, never an `as const` object),
  `okf/conventions/error-standards.md`, `okf/conventions/testing-standards.md`.

## Operating instructions

- Read `okf/modules/npm.md` before changing anything; re-check the dependency
  guardrail against `okf/decisions/npm-tier-guardrail.md` before adding a dependency.
- Verify a claim against `src/` and `__test__/` before acting on it; the
  bundle describes the present, and the source settles disputes.
- Tests provide layers via top-level `layer(...)`, assert with `assert.*`,
  and take any `FileSystem` from `@effected/memfs`.

```bash
pnpm vitest run packages/npm          # from the repo root
pnpm build --filter @effected/npm
```

A prod `issues.json` with `suppressed: 0` means the build did not run
properly.
