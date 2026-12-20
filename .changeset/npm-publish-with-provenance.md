---
"@effected/npm": minor
---

## Features

### `PackagePublish.publishWithProvenance` signs a publish to a registry other than npmjs

`publishTarball` drops npm's `--provenance` for any registry but npmjs. `publishWithProvenance` publishes a packed tarball with provenance anywhere else, through `pnpm publish <tarball> --provenance --registry <registry> [--tag] [--access] --no-git-checks`. It takes the credential itself, so no `setupAuth` call comes first.

```ts
import { PackagePublish } from "@effected/npm";
import { Effect, Redacted } from "effect";

const publish = (tarballPath: string, token: string) =>
	Effect.gen(function* () {
		const packages = yield* PackagePublish;
		return yield* packages.publishWithProvenance(tarballPath, {
			registry: "https://npm.pkg.github.com",
			credential: { kind: "token", token: Redacted.make(token) },
			tag: "latest",
			access: "public",
			pnpmSpec: "pnpm@12.30.1",
		});
	});
```

The outcome is a `ProvenancePublishOutcome`: `pnpmVersion`, and `provenanceUrl` when pnpm printed a transparency-log URL. `pnpmSpec` fetches that pnpm through the project's launcher, as `NpmExecutor.dlx` does for npm; left out, the `pnpm` on `PATH` runs.

pnpm publishes to a scope registry named in `~/.npmrc`, its global `auth.ini`, a project `.npmrc` or the tarball's own `publishConfig`, in place of `--registry`. The method closes each of those:

* It reads the tarball's `package.json` first and refuses, before anything runs, a `publishConfig` that names a registry (`registry` or any `@scope:registry` key), with `PublishError` kind `"registry-override"`. A tarball whose `package.json` cannot be read fails kind `"manifest"`.
* It checks the pnpm that will publish against `PackagePublish.provenancePnpmFloor` (`"12.30.1"`). An older pnpm, or one whose version cannot be read, fails kind `"pnpm-version"` and nothing is published.
* It runs from an empty temporary directory whose npmrc holds only this registry's credential, with the user npmrc, pnpm's global `auth.ini` and the project config pointed into that directory. The directory is removed however the publish ends.
* It leaves the Actions identity variables in place, because provenance on GitHub Actions needs the token service.
* It publishes once. It never retries, and never falls back to a publish without `--provenance`.

### Test doubles

`PackagePublish.makeTest`, `layerTest` and `recording` accept `publishWithProvenance`. `recording` adds `provenancePublishCalls()`, which returns each call as a `RecordedProvenancePublish`: the tarball, registry, tag, access, pnpm spec, credential kind and workload audience, never the credential's value.

## Breaking Changes

### `PublishError.kind` gains three values

`PublishError.kind` now also holds `"manifest"`, `"registry-override"` and `"pnpm-version"`, which only `publishWithProvenance` raises. A TypeScript `switch` over `kind` that is exhaustive, with a `never` check in its default arm, stops compiling until it handles them. The `"executor"` message now says a pinned npm or pnpm needs a launcher.
