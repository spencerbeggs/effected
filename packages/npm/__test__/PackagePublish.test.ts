import { assert, describe, it } from "@effect/vitest";
import { LocalExec } from "@effected/commands";
import type { MemoryFileSystemFaults, MemoryFileSystemHandle, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { SpanCapture } from "@effected/testing";
import { Effect, Exit, Layer, PlatformError, Redacted, Result } from "effect";
import { Attr } from "../src/internal/telemetry.js";
import { NpmExecutor } from "../src/NpmExecutor.js";
import { PackagePublish, PackedTarball } from "../src/PackagePublish.js";
import { PublishError } from "../src/PublishError.js";
import type { PublishCredential } from "../src/RegistryCredential.js";
import { basicCredentialFromPairResult, workloadCredential } from "../src/RegistryCredential.js";
import type { ScriptResult } from "./publish-fixtures.js";
import { fakeDigest, scripted } from "./publish-fixtures.js";

const HOME = "/home/runner";
const NPMRC = `${HOME}/.npmrc`;
const TOKEN = Redacted.make("s3cr3t-token");
const TOKEN_CREDENTIAL = { kind: "token", token: TOKEN } as const;

/** One packed tarball, as both npm majors describe it. */
const packEntry = {
	id: "pkg@1.1.0",
	name: "pkg",
	version: "1.1.0",
	filename: "pkg-1.1.0.tgz",
	integrity: "sha512-abc123==",
	size: 2048,
	unpackedSize: 8192,
	entryCount: 12,
};

/** `npm pack --json` output as npm 11 emits it: an array of one entry. */
const packJson = JSON.stringify([packEntry]);

/**
 * `npm pack --json` output as npm 12 emits it: an object keyed by package
 * name — verified against `npm@12.0.2`'s `lib/commands/pack.js`, which hands
 * `logTar` the tarball's `name` as the key where 11 handed it the index.
 */
const packJsonNpm12 = JSON.stringify({ [packEntry.name]: packEntry });

interface Harness {
	readonly run: <A, E>(program: Effect.Effect<A, E, PackagePublish>) => Effect.Effect<A, E>;
	readonly spawner: ReturnType<typeof scripted>;
	readonly fs: MemoryFileSystemHandle;
}

const harness = (options?: {
	readonly script?: (command: string, args: ReadonlyArray<string>) => ScriptResult;
	readonly local?: Layer.Layer<LocalExec>;
	readonly files?: MemoryFileSystemSeed;
	readonly faults?: MemoryFileSystemFaults;
}): Harness => {
	const spawner = scripted(options?.script ?? (() => ({ stdout: packJson, exit: 0 })));
	// The runner's home directory exists, as it does on a real runner: a write
	// into a missing directory fails honestly on memfs, as it would on disk.
	const fs = MemoryFileSystem.makeSync(
		{ [HOME]: MemoryFileSystem.directory(), ...options?.files },
		options?.faults === undefined ? undefined : { faults: options.faults },
	);
	const layer = PackagePublish.layer.pipe(
		Layer.provide(Layer.mergeAll(spawner.layer, fs.layer, fakeDigest, options?.local ?? LocalExec.layerNone)),
	);
	return { run: (program) => Effect.provide(program, layer), spawner, fs };
};

/** The written npmrc — asserting it exists rather than reading absence as `""`. */
const npmrcOf = (h: Harness): string => {
	const text = h.fs.volume.text(NPMRC);
	assert.isDefined(text, "setupAuth wrote no npmrc");
	return text;
};

const publisher = Effect.gen(function* () {
	return yield* PackagePublish;
});

describe("NpmExecutor", () => {
	it.effect("ambient runs the runner's own npm", () =>
		Effect.gen(function* () {
			const command = yield* NpmExecutor.ambient.command(["publish"]);
			assert.strictEqual(command.command, "npm");
			assert.deepStrictEqual([...command.args], ["publish"]);
		}).pipe(Effect.provide(LocalExec.layerNone)),
	);

	it.effect("dlx runs a PINNED npm through the launcher — the OIDC path", () =>
		// `pnpm dlx npm@11 publish` fetches a fresh npm rather than the runner's
		// bundled one, which is what trusted publishing needs (npm >= 11.5.1;
		// GitHub runners ship 10.x).
		Effect.gen(function* () {
			const command = yield* NpmExecutor.dlx("npm@11").command(["publish"]);
			assert.deepStrictEqual([command.command, ...command.args], ["pnpm", "dlx", "npm@11", "publish"]);
		}).pipe(Effect.provide(LocalExec.layerFor("pnpm"))),
	);

	it.effect("withCacheDir splices --cache into an ambient invocation", () =>
		// GitHub's macOS runner images ship a partially root-owned
		// ~/.npm/_cacache and npm hard-fails EACCES before doing any work, so
		// every pack/publish there dies until the cache is redirected.
		Effect.gen(function* () {
			const command = yield* NpmExecutor.ambient.withCacheDir("/tmp/npm-cache").command(["pack", "--json"]);
			assert.deepStrictEqual([...command.args], ["pack", "--json", "--cache", "/tmp/npm-cache"]);
		}).pipe(Effect.provide(LocalExec.layerNone)),
	);

	it.effect("splices into the dlx form too, AFTER the spec", () =>
		// The flags belong to npm, not to the launcher: `pnpm dlx npm@11 pack
		// --cache X`, never `pnpm dlx --cache X npm@11 pack`.
		Effect.gen(function* () {
			const command = yield* NpmExecutor.dlx("npm@11").withCacheDir("/tmp/c").command(["pack"]);
			assert.deepStrictEqual(
				[command.command, ...command.args],
				["pnpm", "dlx", "npm@11", "pack", "--cache", "/tmp/c"],
			);
		}).pipe(Effect.provide(LocalExec.layerFor("pnpm"))),
	);

	it.effect("appends extraArgs after the cache redirect", () =>
		Effect.gen(function* () {
			const command = yield* NpmExecutor.ambient
				.withCacheDir("/tmp/c")
				.withExtraArgs(["--loglevel", "warn"])
				.command(["view", "pkg"]);
			assert.deepStrictEqual([...command.args], ["view", "pkg", "--cache", "/tmp/c", "--loglevel", "warn"]);
		}).pipe(Effect.provide(LocalExec.layerNone)),
	);

	it.effect("keeps the pin when copied, so a redirect cannot silently drop dlx", () =>
		// A copy that lost `spec` would degrade a pinned npm to the ambient one —
		// the exact OIDC failure the pin exists to avoid, reintroduced by an
		// unrelated cache option.
		Effect.gen(function* () {
			const command = yield* NpmExecutor.dlx("npm@11").withExtraArgs(["--ignore-scripts"]).command(["pack"]);
			assert.deepStrictEqual([command.command, ...command.args], ["pnpm", "dlx", "npm@11", "pack", "--ignore-scripts"]);
		}).pipe(Effect.provide(LocalExec.layerFor("pnpm"))),
	);

	it.effect("adds nothing when neither option is set", () =>
		Effect.gen(function* () {
			const command = yield* NpmExecutor.ambient.command(["publish"]);
			assert.deepStrictEqual([...command.args], ["publish"]);
		}).pipe(Effect.provide(LocalExec.layerNone)),
	);

	it.effect("dlx without a local launcher fails typed rather than silently running ambient npm", () =>
		// Degrading to the bundled npm here would reintroduce the exact bug the
		// dlx dispatch exists to work around, and it would do it invisibly.
		Effect.gen(function* () {
			const error = yield* Effect.flip(NpmExecutor.dlx("npm@11").command(["publish"]));
			assert.instanceOf(error, PublishError);
			assert.strictEqual(error.kind, "executor");
		}).pipe(Effect.provide(LocalExec.layerNone)),
	);
});

describe("PackagePublish.setupAuth", () => {
	it.effect("writes the auth token to the npmrc, never to argv", () =>
		Effect.gen(function* () {
			const h = harness();
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({ registry: "https://registry.npmjs.org", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
				),
			);
			const written = npmrcOf(h);
			assert.include(written, "s3cr3t-token");
			assert.lengthOf(h.spawner.spawns, 0, "setupAuth must not spawn anything — the token stays off the process table");
		}),
	);

	it.effect("nerf-darts the registry key WITH a trailing slash", () =>
		// npm matches `//host/path/:_authToken`. Without the trailing slash the
		// key is never matched and the publish goes out unauthenticated — a v3
		// bug fix that must not regress.
		Effect.gen(function* () {
			const h = harness();
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({ registry: "https://npm.pkg.github.com", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
				),
			);
			assert.include(npmrcOf(h), "//npm.pkg.github.com/:_authToken=");
		}),
	);

	it.effect("strips a scheme and preserves a registry path", () =>
		Effect.gen(function* () {
			const h = harness();
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({
						registry: "https://example.com/artifactory/api/npm/repo",
						credential: TOKEN_CREDENTIAL,
						npmrcPath: NPMRC,
					}),
				),
			);
			assert.include(npmrcOf(h), "//example.com/artifactory/api/npm/repo/:_authToken=");
		}),
	);

	it.effect("appends to an existing npmrc rather than clobbering it", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: "registry=https://registry.npmjs.org\n" } });
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({ registry: "https://registry.npmjs.org", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
				),
			);
			const written = npmrcOf(h);
			assert.include(written, "registry=https://registry.npmjs.org");
			assert.include(written, "_authToken=");
		}),
	);

	it.effect("writes a fresh npmrc when none exists (NotFound is the only read failure treated as empty)", () =>
		Effect.gen(function* () {
			const h = harness();
			assert.isUndefined(h.fs.volume.text(NPMRC));
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({ registry: "https://registry.npmjs.org", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
				),
			);
			assert.include(npmrcOf(h), "_authToken=");
		}),
	);

	it.effect("fails kind auth and leaves an unreadable npmrc untouched (PermissionDenied)", () =>
		Effect.gen(function* () {
			const prior = "registry=https://registry.npmjs.org\n//other.example/:_authToken=keep-me\n";
			const h = harness({
				files: { [NPMRC]: prior },
				faults: {
					readFile: (path) =>
						Effect.fail(
							PlatformError.systemError({
								_tag: "PermissionDenied",
								module: "FileSystem",
								method: "readFile",
								pathOrDescriptor: path,
							}),
						),
				},
			});
			const exit = yield* Effect.exit(
				h.run(
					Effect.flatMap(publisher, (p) =>
						p.setupAuth({ registry: "https://registry.npmjs.org", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
					),
				),
			);
			assert.isTrue(Exit.isFailure(exit));
			const error = Exit.isFailure(exit) ? Exit.findErrorOption(exit) : undefined;
			assert.isTrue(error !== undefined && error._tag === "Some");
			if (error !== undefined && error._tag === "Some") {
				assert.instanceOf(error.value, PublishError);
				assert.strictEqual((error.value as PublishError).kind, "auth");
			}
			assert.strictEqual(h.fs.volume.text(NPMRC), prior);
		}),
	);

	it.effect("fails kind auth when the npmrc path is a directory (BadResource)", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: MemoryFileSystem.directory() } });
			const exit = yield* Effect.exit(
				h.run(
					Effect.flatMap(publisher, (p) =>
						p.setupAuth({ registry: "https://registry.npmjs.org", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
					),
				),
			);
			assert.isTrue(Exit.isFailure(exit));
			const error = Exit.isFailure(exit) ? Exit.findErrorOption(exit) : undefined;
			assert.isTrue(error !== undefined && error._tag === "Some");
			if (error !== undefined && error._tag === "Some") {
				assert.strictEqual((error.value as PublishError).kind, "auth");
				// Only the READ failure names the npmrc; a failed write carries no subject.
				assert.strictEqual((error.value as PublishError).subject, NPMRC);
			}
		}),
	);

	it.effect("names the registry with its userinfo redacted on an auth failure", () =>
		Effect.gen(function* () {
			const password = "SECRET_publish_registry_password_5d5d";
			const h = harness({ files: { [NPMRC]: MemoryFileSystem.directory() } });
			const error = yield* Effect.flip(
				h.run(
					Effect.flatMap(publisher, (p) =>
						p.setupAuth({
							registry: `https://ci:${password}@npm.acme.dev`,
							credential: TOKEN_CREDENTIAL,
							npmrcPath: NPMRC,
						}),
					),
				),
			);
			assert.instanceOf(error, PublishError);
			assert.strictEqual(error.kind, "auth");
			assert.strictEqual(error.registry, "https://REDACTED:REDACTED@npm.acme.dev");
			assert.notInclude(error.message, password);
		}),
	);
});

describe("PackagePublish.pack", () => {
	it.effect("parses npm pack --json into a PackedTarball", () =>
		Effect.gen(function* () {
			const h = harness({ files: { "/repo/pkg/pkg-1.1.0.tgz": "bytes" } });
			const packed = yield* h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg")));
			assert.instanceOf(packed, PackedTarball);
			assert.strictEqual(packed.name, "pkg");
			assert.strictEqual(packed.version, "1.1.0");
			assert.strictEqual(packed.integrity, "sha512-abc123==");
			assert.strictEqual(packed.packedSize, 2048);
			assert.strictEqual(packed.unpackedSize, 8192);
			assert.strictEqual(packed.fileCount, 12);
			assert.include(packed.tarballPath, "pkg-1.1.0.tgz");
		}),
	);

	it.effect("parses npm 12's name-keyed pack --json to the same PackedTarball", () =>
		// The 12.0.0 breaking change: `pack --json` and `publish --json` share
		// one shape, an object keyed by package name. Both majors are in the
		// support window, so the keyed form decodes to the identical record.
		Effect.gen(function* () {
			const h = harness({
				script: () => ({ stdout: packJsonNpm12, exit: 0 }),
				files: { "/repo/pkg/pkg-1.1.0.tgz": "bytes" },
			});
			const packed = yield* h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg")));
			assert.strictEqual(packed.name, "pkg");
			assert.strictEqual(packed.version, "1.1.0");
			assert.strictEqual(packed.integrity, "sha512-abc123==");
			assert.strictEqual(packed.packedSize, 2048);
			assert.strictEqual(packed.fileCount, 12);
			assert.include(packed.tarballPath, "pkg-1.1.0.tgz");
		}),
	);

	it.effect("a keyed object whose entry is malformed still fails with kind 'output'", () =>
		// The keyed branch is not a lenient catch-all: an entry missing its
		// filename is rejected the same way the array form rejects it.
		Effect.gen(function* () {
			const { filename: _dropped, ...noFilename } = packEntry;
			const h = harness({ script: () => ({ stdout: JSON.stringify({ pkg: noFilename }), exit: 0 }) });
			const error = yield* Effect.flip(h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg"))));
			assert.strictEqual(error.kind, "output");
		}),
	);

	it.effect("an empty keyed object fails with kind 'output', like an empty array", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "{}", exit: 0 }) });
			const error = yield* Effect.flip(h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg"))));
			assert.strictEqual(error.kind, "output");
		}),
	);

	it.effect("runs npm pack in the package directory", () =>
		Effect.gen(function* () {
			const h = harness({ files: { "/repo/pkg/pkg-1.1.0.tgz": "bytes" } });
			yield* h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg")));
			assert.strictEqual(h.spawner.spawns[0]?.cwd, "/repo/pkg");
			assert.deepStrictEqual([...(h.spawner.spawns[0]?.args ?? [])], ["pack", "--json"]);
		}),
	);

	it.effect("computes a sha256 over the tarball BYTES, distinct from the integrity", () =>
		// The registry's `integrity` (sha512 SRI, base64) and the attestation
		// subject digest (sha256, hex) are different algorithms in different
		// encodings; conflating them is a silent attestation failure.
		Effect.gen(function* () {
			const h = harness({ files: { "/repo/pkg/pkg-1.1.0.tgz": "tarball-bytes" } });
			const packed = yield* h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg")));
			assert.strictEqual(packed.sha256Hex, "0dab", "the fake digest of a 13-byte body, hex-encoded");
			assert.notStrictEqual(packed.sha256Hex, packed.integrity);
		}),
	);

	it.effect("a non-zero npm pack fails typed with kind 'pack'", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stderr: "npm error code EJSONPARSE", exit: 1 }) });
			const error = yield* Effect.flip(h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg"))));
			assert.instanceOf(error, PublishError);
			assert.strictEqual(error.kind, "pack");
		}),
	);

	it.effect("unreadable pack output fails with kind 'output', not 'pack'", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "not json", exit: 0 }) });
			const error = yield* Effect.flip(h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg"))));
			assert.strictEqual(error.kind, "output");
		}),
	);

	it.effect("an unreadable tarball fails with kind 'digest' — npm SUCCEEDED", () =>
		// Reporting this as "npm pack failed" would send a reader to npm's output
		// looking for an error npm never produced. The tarball is deliberately
		// not seeded here.
		Effect.gen(function* () {
			const h = harness();
			const error = yield* Effect.flip(h.run(Effect.flatMap(publisher, (p) => p.pack("/repo/pkg"))));
			assert.strictEqual(error.kind, "digest");
			assert.include(error.message, "could not be read for hashing");
		}),
	);
});

describe("PackagePublish.publishTarball", () => {
	const publishArgs = (h: Harness) => [...(h.spawner.spawns[0]?.args ?? [])];

	it.effect("uploads the named tarball to the named registry", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "+ pkg@1.1.0", exit: 0 }) });
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/pkg-1.1.0.tgz", { registry: "https://registry.npmjs.org" }),
				),
			);
			const args = publishArgs(h);
			assert.include(args, "publish");
			assert.include(args, "/tmp/pkg-1.1.0.tgz");
			assert.include(args, "--registry");
			assert.include(args, "https://registry.npmjs.org");
		}),
	);

	it.effect("passes tag, access and provenance only when asked", () =>
		Effect.gen(function* () {
			const plain = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* plain.run(
				Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" })),
			);
			assert.notInclude(publishArgs(plain), "--provenance");
			assert.notInclude(publishArgs(plain), "--tag");

			const full = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* full.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", {
						// The public registry, because `--provenance` is npm-only —
						// see the pair of provenance tests below.
						registry: "https://registry.npmjs.org",
						tag: "next",
						access: "public",
						provenance: true,
					}),
				),
			);
			const args = publishArgs(full);
			assert.include(args, "--provenance");
			assert.deepStrictEqual(args.slice(args.indexOf("--tag"), args.indexOf("--tag") + 2), ["--tag", "next"]);
			assert.deepStrictEqual(args.slice(args.indexOf("--access"), args.indexOf("--access") + 2), [
				"--access",
				"public",
			]);
		}),
	);

	it.effect("drops --provenance for a NON-npm registry rather than failing the publish", () =>
		// npm rejects `--provenance` against GitHub Packages. A release publishing
		// to three registries should not lose two of them to one flag.
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", { registry: "https://npm.pkg.github.com", provenance: true }),
				),
			);
			assert.notInclude(publishArgs(h), "--provenance");
		}),
	);

	it.effect("keeps --provenance for the public npm registry", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", { registry: "https://registry.npmjs.org", provenance: true }),
				),
			);
			assert.include(publishArgs(h), "--provenance");
		}),
	);

	it.effect("captures npm's provenance URL when it prints one", () =>
		Effect.gen(function* () {
			const h = harness({
				script: () => ({
					stdout:
						"npm notice Provenance statement published to transparency log: https://search.sigstore.dev/?logIndex=42\n",
					exit: 0,
				}),
			});
			const outcome = yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", { registry: "https://r.example", provenance: true }),
				),
			);
			assert.strictEqual(outcome.provenanceUrl, "https://search.sigstore.dev/?logIndex=42");
			assert.strictEqual(outcome.auth, "unknown");
		}),
	);

	it.effect("reports no provenance URL when npm printed none", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "+ pkg@1.1.0", exit: 0 }) });
			const outcome = yield* h.run(
				Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" })),
			);
			assert.isUndefined(outcome.provenanceUrl);
			// No oidc line at all: outside CI, or an npm without trusted publishing.
			assert.strictEqual(outcome.auth, "unknown");
		}),
	);

	it.effect("tokenAuth strips every identity-token source so npm uses the configured credential", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			const outcome = yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", { registry: "https://r.example", tokenAuth: true }),
				),
			);
			const env = h.spawner.spawns[0]?.env ?? {};
			// NPM_ID_TOKEN is npm's FIRST identity-token source, read before the
			// Actions token service: leaving it set still lets the exchange happen.
			assert.strictEqual(env.NPM_ID_TOKEN, "");
			assert.strictEqual(env.ACTIONS_ID_TOKEN_REQUEST_URL, "");
			assert.strictEqual(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, "");
			assert.strictEqual(outcome.auth, "configured-credential");
			// The override must EXTEND the parent environment, not replace it — a
			// hermetic env has no PATH, so npm itself would fail to resolve.
			assert.strictEqual(h.spawner.spawns[0]?.extendEnv, true);
		}),
	);

	it.effect("tokenAuth drops --provenance rather than failing the publish", () =>
		// On GitHub Actions npm's provenance needs the token service tokenAuth
		// blanks, and npm fails the whole publish without it.
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", { registry: "https://registry.npmjs.org", provenance: true, tokenAuth: true }),
				),
			);
			assert.notInclude(publishArgs(h), "--provenance");
		}),
	);

	it.effect("without tokenAuth the environment is inherited untouched", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* h.run(Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" })));
			assert.isUndefined(h.spawner.spawns[0]?.env?.NPM_ID_TOKEN);
		}),
	);

	it.effect("runs npm at --loglevel=silly, before the executor's extraArgs so a caller's own level wins", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: "ok", exit: 0 }) });
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.publishTarball("/tmp/t.tgz", {
						registry: "https://r.example",
						executor: NpmExecutor.ambient.withExtraArgs(["--loglevel=notice"]),
					}),
				),
			);
			const args = publishArgs(h);
			const silly = args.indexOf("--loglevel=silly");
			assert.isAtLeast(silly, 0, "the publish must ask npm for its auth markers");
			assert.isAbove(args.indexOf("--loglevel=notice"), silly, "a caller's --loglevel must come later and win");
		}),
	);

	it.effect("reports oidc-exchange when npm logged a successful exchange", () =>
		Effect.gen(function* () {
			const h = harness({
				script: () => ({
					stdout: "+ pkg@1.1.0\n",
					stderr:
						"npm notice Publishing to https://registry.npmjs.org/\nnpm verbose oidc Successfully retrieved and set token\nnpm info ok\n",
					exit: 0,
				}),
			});
			const outcome = yield* h.run(
				Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://registry.npmjs.org" })),
			);
			assert.strictEqual(outcome.auth, "oidc-exchange");
		}),
	);

	it.effect("reports configured-credential when npm logged a skipped exchange", () =>
		Effect.gen(function* () {
			const h = harness({
				script: () => ({
					stdout: "+ pkg@1.1.0\n",
					stderr: "npm silly oidc Skipped because incorrect permissions for id-token within GitHub workflow\n",
					exit: 0,
				}),
			});
			const outcome = yield* h.run(
				Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://registry.npmjs.org" })),
			);
			assert.strictEqual(outcome.auth, "configured-credential");
		}),
	);

	it.effect("a failed publish's output carries npm's error lines, not the silly transcript", () =>
		Effect.gen(function* () {
			const h = harness({
				script: () => ({
					stderr: [
						"npm verbose cli node npm-cli.js",
						"npm silly config load:file:/home/runner/.npmrc",
						"npm http fetch PUT 403 https://registry.npmjs.org/pkg 9ms",
						"npm error 403 Forbidden - PUT https://registry.npmjs.org/pkg",
						"npm verbose exit 1",
					].join("\n"),
					exit: 1,
				}),
			});
			const error = yield* Effect.flip(
				h.run(Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" }))),
			);
			assert.include(error.output ?? "", "npm error 403 Forbidden");
			for (const dropped of ["npm verbose", "npm silly", "npm http"]) {
				assert.notInclude(error.output ?? "", dropped);
			}
		}),
	);

	it.effect("a failed publish falls back to stdout when only silly lines reached stderr", () =>
		Effect.gen(function* () {
			const h = harness({
				script: () => ({ stdout: "the failure, on stdout", stderr: "npm verbose a\nnpm silly b\n", exit: 1 }),
			});
			const error = yield* Effect.flip(
				h.run(Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" }))),
			);
			assert.strictEqual(error.output, "the failure, on stdout");
		}),
	);

	it.effect("a failed publish fails typed with kind 'publish' and the exit code", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stderr: "npm error 403 Forbidden", exit: 1 }) });
			const error = yield* Effect.flip(
				h.run(Effect.flatMap(publisher, (p) => p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" }))),
			);
			assert.strictEqual(error.kind, "publish");
			assert.strictEqual(error.exitCode, 1);
			assert.notInclude(error.message, "403", "npm's own text stays off the message");
			assert.strictEqual(error.output, "npm error 403 Forbidden");
		}),
	);
});

describe("PackagePublish.dryRun", () => {
	it.effect("a clean dry run reports ok with the sizing", () =>
		Effect.gen(function* () {
			const h = harness();
			const outcome = yield* h.run(Effect.flatMap(publisher, (p) => p.dryRun("/repo/pkg")));
			assert.isTrue(outcome.ok);
			assert.strictEqual(outcome.packedSize, 2048);
			assert.strictEqual(outcome.fileCount, 12);
		}),
	);

	it.effect("reads the sizing from npm 12's keyed shape too", () =>
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stdout: packJsonNpm12, exit: 0 }) });
			const outcome = yield* h.run(Effect.flatMap(publisher, (p) => p.dryRun("/repo/pkg")));
			assert.isTrue(outcome.ok);
			assert.strictEqual(outcome.packedSize, 2048);
			assert.strictEqual(outcome.unpackedSize, 8192);
			assert.strictEqual(outcome.fileCount, 12);
		}),
	);

	it.effect("a FAILED dry run is a result, not an error", () =>
		// A package that cannot pack is a valid answer to "would this publish?".
		// The error channel is reserved for a structural failure.
		Effect.gen(function* () {
			const h = harness({ script: () => ({ stderr: "npm error Invalid files glob", exit: 1 }) });
			const outcome = yield* h.run(Effect.flatMap(publisher, (p) => p.dryRun("/repo/pkg")));
			assert.isFalse(outcome.ok);
			assert.include(outcome.output, "Invalid files glob");
		}),
	);

	it.effect("passes --dry-run", () =>
		Effect.gen(function* () {
			const h = harness();
			yield* h.run(Effect.flatMap(publisher, (p) => p.dryRun("/repo/pkg")));
			assert.include([...(h.spawner.spawns[0]?.args ?? [])], "--dry-run");
		}),
	);
});

describe("PackagePublish test double", () => {
	it.effect("layerTest answers a stubbed member", () =>
		Effect.gen(function* () {
			const p = yield* PackagePublish;
			const outcome = yield* p.dryRun("/repo/pkg");
			assert.isTrue(outcome.ok);
		}).pipe(
			Effect.provide(
				PackagePublish.layerTest({
					dryRun: () => Effect.succeed({ ok: true, output: "stubbed" }),
				}),
			),
		),
	);

	it.effect("an unstubbed member dies loudly", () =>
		Effect.gen(function* () {
			const p = yield* PackagePublish;
			const exit = yield* Effect.exit(p.pack("/repo/pkg"));
			if (!Exit.isFailure(exit)) assert.fail("expected a defect from an unstubbed member");
			assert.isTrue(exit.cause.reasons.some((reason) => reason._tag === "Die"));
		}).pipe(Effect.provide(PackagePublish.layerTest())),
	);
});

describe("PackagePublish.setupAuth with basic auth", () => {
	it.effect("writes _auth rather than _authToken, carrying the blob verbatim", () =>
		// npm reads BOTH keys per registry (npm-registry-fetch's `hasAuth` checks
		// `_authToken` then `_auth`) and assigns the `_auth` value straight to an
		// `Authorization: Basic` header with no decode. So the blob must land
		// untouched — re-encoding it here would authenticate as nobody.
		Effect.gen(function* () {
			const h = harness();
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({
						registry: "https://registry.example.test",
						credential: { kind: "basic", encoded: Redacted.make("dXNlcjpwYXNz") },
						npmrcPath: NPMRC,
					}),
				),
			);
			const written = npmrcOf(h);
			assert.include(written, "//registry.example.test/:_auth=dXNlcjpwYXNz");
			assert.notInclude(written, "_authToken");
			assert.lengthOf(h.spawner.spawns, 0, "the credential stays off the process table");
		}),
	);

	it.effect("nerf-darts the basic key with a trailing slash, same as the token key", () =>
		Effect.gen(function* () {
			const h = harness();
			yield* h.run(
				Effect.flatMap(publisher, (p) =>
					p.setupAuth({
						registry: "https://example.com/artifactory/api/npm/repo",
						credential: { kind: "basic", encoded: Redacted.make("YWJj") },
						npmrcPath: NPMRC,
					}),
				),
			);
			assert.include(npmrcOf(h), "//example.com/artifactory/api/npm/repo/:_auth=YWJj");
		}),
	);
});

describe("PackagePublish.setupAuth replaces its own key", () => {
	const HOST = "https://registry.npmjs.org";
	const KEY = "//registry.npmjs.org/:_authToken";
	const run = (h: Harness, options: { registry?: string; credential?: PublishCredential } = {}) =>
		h.run(
			Effect.flatMap(publisher, (p) =>
				p.setupAuth({
					registry: options.registry ?? HOST,
					credential: options.credential ?? TOKEN_CREDENTIAL,
					npmrcPath: NPMRC,
				}),
			),
		);

	it.effect("replaces an existing token line in place, keeping the other lines and their order", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: `a=1\n${KEY}=old\n; note\nb = 2\n` } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `a=1\n${KEY}=s3cr3t-token\n; note\nb = 2\n`);
		}),
	);

	it.effect("appends when no line matches", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: "a=1\nno-newline=2" } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `a=1\nno-newline=2\n${KEY}=s3cr3t-token\n`);
		}),
	);

	it.effect("collapses duplicates into the first position", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: `${KEY}=one\nx=1\n ${KEY} = two\ny=2\n${KEY}=three\n` } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `${KEY}=s3cr3t-token\nx=1\ny=2\n`);
		}),
	);

	it.effect("does not touch a line for a different registry host", () =>
		Effect.gen(function* () {
			const other = "//npm.pkg.github.com/:_authToken=keep-me";
			const h = harness({ files: { [NPMRC]: `${other}\n${KEY}=old\n` } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `${other}\n${KEY}=s3cr3t-token\n`);
		}),
	);

	it.effect("a second call for the same registry leaves exactly one key, holding the newer credential", () =>
		Effect.gen(function* () {
			// npm reads the first matching key, so an appended second line would be
			// shadowed by the first and the re-minted credential never used.
			const h = harness();
			yield* run(h);
			yield* run(h, { credential: { kind: "token", token: Redacted.make("re-minted") } });
			assert.strictEqual(npmrcOf(h), `${KEY}=re-minted\n`);
		}),
	);

	it.effect("replaces only the exact key: no trailing slash, no other path", () =>
		Effect.gen(function* () {
			const lines = [
				"//registry.npmjs.org:_authToken=no-slash",
				"//registry.npmjs.org/x/:_auth=other-path-basic",
				"//registry.npmjs.org/x/:_authToken=other-path",
				"registry.npmjs.org/:_authToken=no-nerf",
			];
			const h = harness({ files: { [NPMRC]: `${lines.join("\n")}\n` } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `${lines.join("\n")}\n${KEY}=s3cr3t-token\n`);
		}),
	);

	it.effect("a basic credential replaces _auth and clears the same registry's _authToken, which npm reads first", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: `${KEY}=tok\n//registry.npmjs.org/:_auth=old\nx=1\n` } });
			yield* run(h, { credential: { kind: "basic", encoded: Redacted.make("YWJj") } });
			assert.strictEqual(npmrcOf(h), "//registry.npmjs.org/:_auth=YWJj\nx=1\n");
		}),
	);

	it.effect("a token credential clears the same registry's _auth even when it has to append", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: "a=1\n//registry.npmjs.org/:_auth=old\nb=2\n" } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `a=1\nb=2\n${KEY}=s3cr3t-token\n`);
		}),
	);

	it.effect("keeps the registry path in the key and treats a missing trailing slash as the same registry", () =>
		Effect.gen(function* () {
			const scoped = "//registry.savvyweb.systems/npm/:_authToken";
			const sibling = "//registry.savvyweb.systems/other/:_authToken=keep-me";
			const h = harness({ files: { [NPMRC]: `${sibling}\n${scoped}=old\n` } });
			yield* run(h, { registry: "https://registry.savvyweb.systems/npm" });
			assert.strictEqual(npmrcOf(h), `${sibling}\n${scoped}=s3cr3t-token\n`);
		}),
	);

	// Bytes, not `volume.text`, which drops a byte order mark.
	const assertBytes = (h: Harness, expected: string) =>
		assert.deepStrictEqual(h.fs.volume.bytes(NPMRC), new TextEncoder().encode(expected));

	for (const [name, before, expected] of [
		["replaces a key in a marked file", `\uFEFFa=1\n${KEY}=old\n`, `\uFEFFa=1\n${KEY}=s3cr3t-token\n`],
		["replaces a key on the marked first line", `\uFEFF${KEY}=old\n`, `\uFEFF${KEY}=s3cr3t-token\n`],
		["appends to a marked file", "\uFEFFa=1\n", `\uFEFFa=1\n${KEY}=s3cr3t-token\n`],
		["appends to a file holding only a mark", "\uFEFF", `\uFEFF${KEY}=s3cr3t-token\n`],
		["gives a new file no mark", undefined, `${KEY}=s3cr3t-token\n`],
	] as const) {
		it.effect(name, () =>
			Effect.gen(function* () {
				const h = harness(before === undefined ? {} : { files: { [NPMRC]: before } });
				yield* run(h);
				assertBytes(h, expected);
			}),
		);
	}
});

describe("PackagePublish.setupAuth with a workload credential", () => {
	const HOST = "https://registry.savvyweb.systems/npm";
	const TOKEN_KEY = "//registry.savvyweb.systems/npm/:_authToken";
	const workload = workloadCredential({
		audience: "https://registry.savvyweb.systems",
		prefix: "pnpr_workload_",
		identityToken: Redacted.make("hdr.payload.sig"),
	});
	const run = (h: Harness) =>
		h.run(Effect.flatMap(publisher, (p) => p.setupAuth({ registry: HOST, credential: workload, npmrcPath: NPMRC })));

	it.effect("writes the prefixed token under _authToken, never _auth, and spawns nothing", () =>
		// A ternary over `kind === "token"` sent every other kind to `_auth`:
		// the workload token would have been written as a basic blob.
		Effect.gen(function* () {
			const h = harness();
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `${TOKEN_KEY}=pnpr_workload_hdr.payload.sig\n`);
			assert.lengthOf(h.spawner.spawns, 0);
		}),
	);

	it.effect("annotates the span with the credential kind and audience, and never the npmrc path", () =>
		Effect.gen(function* () {
			const h = harness();
			const { spans } = yield* SpanCapture.run(run(h));
			const span = spans.find((s) => s.name === "effected.npm.PackagePublish.setupAuth");
			assert.strictEqual(span?.attributes.get(Attr.credentialKind), "workload");
			assert.strictEqual(span?.attributes.get(Attr.audience), "https://registry.savvyweb.systems");
			assert.isFalse(span?.attributes.has("effected.npm.npmrc_path"), "a filesystem location is never recorded");
			assert.notInclude([...(span?.attributes.values() ?? [])], NPMRC);
			assert.isFalse(span?.attributes.has("credential"), "the old bare key is gone");
		}),
	);

	it.effect("annotates no audience for a token credential", () =>
		Effect.gen(function* () {
			const h = harness();
			const { spans } = yield* SpanCapture.run(
				h.run(
					Effect.flatMap(publisher, (p) =>
						p.setupAuth({ registry: HOST, credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC }),
					),
				),
			);
			const span = spans.find((s) => s.name === "effected.npm.PackagePublish.setupAuth");
			assert.strictEqual(span?.attributes.get(Attr.credentialKind), "token");
			assert.isFalse(span?.attributes.has(Attr.audience));
		}),
	);

	it.effect("replaces an existing _authToken line in place", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: `a=1\n${TOKEN_KEY}=stale\nb=2\n` } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `a=1\n${TOKEN_KEY}=pnpr_workload_hdr.payload.sig\nb=2\n`);
		}),
	);

	it.effect("clears the same registry's stale _auth line, which would otherwise outlive it", () =>
		Effect.gen(function* () {
			const h = harness({ files: { [NPMRC]: "//registry.savvyweb.systems/npm/:_auth=b2xk\nx=1\n" } });
			yield* run(h);
			assert.strictEqual(npmrcOf(h), `x=1\n${TOKEN_KEY}=pnpr_workload_hdr.payload.sig\n`);
		}),
	);
});

describe("PackagePublish.recording", () => {
	it.effect("records each setupAuth call's registry, npmrc, kind and workload audience, never the value", () =>
		Effect.gen(function* () {
			const recorder = PackagePublish.recording();
			yield* Effect.gen(function* () {
				const p = yield* PackagePublish;
				yield* p.setupAuth({ registry: "https://r.example", credential: TOKEN_CREDENTIAL, npmrcPath: NPMRC });
				yield* p.setupAuth({
					registry: "https://w.example",
					credential: workloadCredential({ audience: "aud", prefix: "p_", identityToken: Redacted.make("jwt") }),
					npmrcPath: NPMRC,
				});
			}).pipe(Effect.provide(recorder.layer));
			const calls = recorder.setupAuthCalls();
			assert.deepStrictEqual(calls, [
				{ registry: "https://r.example", npmrcPath: NPMRC, kind: "token" },
				{ registry: "https://w.example", npmrcPath: NPMRC, kind: "workload", audience: "aud" },
			]);
			assert.notInclude(JSON.stringify(calls), "jwt");
			assert.notInclude(JSON.stringify(calls), "s3cr3t");
		}),
	);

	it.effect("other members die unless overridden", () =>
		Effect.gen(function* () {
			const recorder = PackagePublish.recording({
				publishTarball: () => Effect.succeed({ auth: "configured-credential" }),
			});
			const p = yield* Effect.provide(publisher, recorder.layer);
			const outcome = yield* p.publishTarball("/tmp/t.tgz", { registry: "https://r.example" });
			assert.strictEqual(outcome.auth, "configured-credential");
			const exit = yield* Effect.exit(p.pack("/repo/pkg"));
			if (!Exit.isFailure(exit)) assert.fail("expected a defect from an unstubbed member");
			assert.isTrue(exit.cause.reasons.some((reason) => reason._tag === "Die"));
		}),
	);
});

describe("basicCredentialFromPairResult", () => {
	it("encodes the pair the way npm's own username/_password path does", () => {
		const result = basicCredentialFromPairResult("user", Redacted.make("pass"));
		if (!Result.isSuccess(result)) return assert.fail("expected a credential");
		assert.strictEqual(result.success.kind, "basic");
		// base64("user:pass"), computed independently.
		assert.strictEqual(Redacted.value(result.success.encoded), "dXNlcjpwYXNz");
	});

	it("refuses a colon in the username as a typed failure, not a throw", () => {
		// The separator is positional and unescapable: "a:b" + ":" + "c" re-splits
		// on the server as user "a", password "b:c".
		const result = basicCredentialFromPairResult("a:b", Redacted.make("c"));
		if (!Result.isFailure(result)) return assert.fail("expected a refusal");
		assert.strictEqual(result.failure._tag, "BasicCredentialError");
		assert.strictEqual(result.failure.reason, "colon-in-username");
		assert.include(result.failure.message, "colon");
	});

	it("accepts a colon in the password, which the server splits off correctly", () => {
		const result = basicCredentialFromPairResult("user", Redacted.make("p:ss"));
		if (!Result.isSuccess(result)) return assert.fail("expected a credential");
		// base64("user:p:ss")
		assert.strictEqual(Redacted.value(result.success.encoded), "dXNlcjpwOnNz");
	});

	it("keeps the encoded credential out of any loggable value", () => {
		const result = basicCredentialFromPairResult("user", Redacted.make("pass"));
		if (!Result.isSuccess(result)) return assert.fail("expected a credential");
		assert.notInclude(String(result.success.encoded), "dXNlcjpwYXNz");
	});
});

describe("workloadCredential", () => {
	it("prefixes the identity token, keeps the audience, and stays Redacted", () => {
		const credential = workloadCredential({
			audience: "https://registry.example",
			prefix: "pnpr_workload_",
			identityToken: Redacted.make("hdr.payload.sig"),
		});
		assert.strictEqual(credential.kind, "workload");
		assert.strictEqual(credential.audience, "https://registry.example");
		assert.strictEqual(Redacted.value(credential.token), "pnpr_workload_hdr.payload.sig");
		assert.notInclude(String(credential.token), "hdr.payload.sig");
		assert.notInclude(JSON.stringify(credential), "hdr.payload.sig");
	});
});
