import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as LocalExec from "@effected/commands/LocalExec";
import { ScriptedSpawner } from "@effected/commands/testing";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { SpanCapture } from "@effected/testing";
import { Cause, Effect, Exit, Fiber, Layer, Option, Redacted } from "effect";
import { Attr } from "../src/internal/telemetry.js";
import type { ProvenancePublishOptions } from "../src/PackagePublish.js";
import { PackagePublish } from "../src/PackagePublish.js";
import type { PublishCredential } from "../src/RegistryCredential.js";
import { workloadCredential } from "../src/RegistryCredential.js";
import { fakeDigest } from "./publish-fixtures.js";

/*
 * `PackagePublish.publishWithProvenance` runs `pnpm publish --provenance` from an empty temporary directory whose only
 * config is a one-line npmrc. The scripted pnpm sees what a real one would: the argv, the working directory, the
 * environment overlay, and (read from the memory volume at spawn time) the files in that directory.
 */

const encoder = new TextEncoder();
const REGISTRY = "https://npm.pkg.github.com";
const TARBALL = "/work/pkg-1.0.0.tgz";
const SECRET = "s3cr3t-provenance-token";
const TOKEN: PublishCredential = { kind: "token", token: Redacted.make(SECRET) };

/** One ustar header block for a regular file. */
const header = (name: string, size: number): Uint8Array => {
	const block = new Uint8Array(512);
	block.set(encoder.encode(name), 0);
	block.set(encoder.encode(`${size.toString(8).padStart(11, "0")}\0`), 124);
	block[156] = "0".charCodeAt(0);
	block.set(encoder.encode("ustar\0"), 257);
	return block;
};

/** A gzipped tarball holding one file, `package/package.json` by default, with `text`. */
const tarballOf = (text: string, name = "package/package.json"): Effect.Effect<Uint8Array> =>
	Effect.promise(async () => {
		const data = encoder.encode(text);
		const padded = new Uint8Array(Math.ceil(data.length / 512) * 512);
		padded.set(data);
		const tar = new Uint8Array(512 + padded.length + 1024);
		tar.set(header(name, data.length), 0);
		tar.set(padded, 512);
		const gz = new Blob([tar as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("gzip"));
		return new Uint8Array(await new Response(gz).arrayBuffer());
	});

const manifest = (extra: Record<string, unknown> = {}): string =>
	JSON.stringify({ name: "@acme/pkg", version: "1.0.0", ...extra });

/** What the scripted publish saw in its working directory when it ran. */
interface SeenAtPublish {
	readonly entries: ReadonlyArray<string> | undefined;
	readonly npmrc: string | undefined;
}

interface Harness {
	readonly fs: MemoryFileSystem.Handle;
	readonly spawns: ReadonlyArray<ScriptedSpawner.SpawnRecord>;
	readonly seen: Array<SeenAtPublish>;
	readonly layer: Layer.Layer<PackagePublish>;
}

const isPublish = (args: ReadonlyArray<string>): boolean => args.includes("publish");
const isVersion = (args: ReadonlyArray<string>): boolean => args.includes("--version");

/**
 * A memory volume holding the tarball and an empty `/tmp`, and a pnpm scripted per invocation: `--version` answers
 * `version` (12.30.1 by default), `publish` answers `publish` (success by default).
 */
const harness = (
	tarball: Uint8Array,
	options: {
		readonly version?: ScriptedSpawner.ScriptResult;
		readonly publish?: ScriptedSpawner.ScriptResult;
		readonly local?: Layer.Layer<LocalExec.LocalExec>;
	} = {},
): Harness => {
	const fs = MemoryFileSystem.makeSync({
		"/work": MemoryFileSystem.directory(),
		[TARBALL]: tarball,
	});
	const seen: Array<SeenAtPublish> = [];
	const holder: { spawns: ReadonlyArray<ScriptedSpawner.SpawnRecord> } = { spawns: [] };
	const spawner = ScriptedSpawner.make((_command, args) => {
		if (isVersion(args)) return options.version ?? { stdout: "12.30.1\n" };
		if (isPublish(args)) {
			const cwd = holder.spawns.at(-1)?.cwd;
			seen.push({
				entries: cwd === undefined ? undefined : fs.volume.readDirectory(cwd),
				npmrc: cwd === undefined ? undefined : fs.volume.text(`${cwd}/npmrc`),
			});
			return options.publish ?? { stdout: "+ @acme/pkg@1.0.0\n" };
		}
		return { exit: 127, stderr: "unexpected command" };
	});
	holder.spawns = spawner.spawns;
	const layer = PackagePublish.layer.pipe(
		Layer.provide(Layer.mergeAll(spawner.layer, fs.layer, fakeDigest, options.local ?? LocalExec.layerNoop)),
	);
	return { fs, spawns: spawner.spawns, seen, layer };
};

const argsOf = (record: ScriptedSpawner.SpawnRecord | undefined): ReadonlyArray<string> =>
	record?.args.map(String) ?? [];

const service = Effect.gen(function* () {
	return yield* PackagePublish;
});

const publishAt = (h: Harness, tarballPath: string, options: Partial<ProvenancePublishOptions> = {}) =>
	Effect.flatMap(service, (p) =>
		p.publishWithProvenance(tarballPath, { registry: REGISTRY, credential: TOKEN, ...options }),
	).pipe(Effect.provide(h.layer));

const publish = (h: Harness, options: Partial<ProvenancePublishOptions> = {}) => publishAt(h, TARBALL, options);

const failWith = (h: Harness, options: Parameters<typeof publish>[1] = {}) => Effect.flip(publish(h, options));

/** The temporary directories left under `/tmp`. */
const leftovers = (h: Harness): ReadonlyArray<string> => h.fs.volume.readDirectory("/tmp") ?? [];

describe("PackagePublish.publishWithProvenance", () => {
	it.effect("runs exactly pnpm publish <tarball> --provenance --registry --tag --access --no-git-checks", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()));
			const outcome = yield* publish(h, { tag: "next", access: "public" });
			assert.deepStrictEqual(outcome, { pnpmVersion: "12.30.1" });
			assert.strictEqual(h.spawns.length, 2);
			assert.deepStrictEqual([h.spawns[0]?.command, ...argsOf(h.spawns[0])], ["pnpm", "--version"]);
			assert.deepStrictEqual(
				[h.spawns[1]?.command, ...argsOf(h.spawns[1])],
				[
					"pnpm",
					"publish",
					TARBALL,
					"--provenance",
					"--registry",
					REGISTRY,
					"--tag",
					"next",
					"--access",
					"public",
					"--no-git-checks",
				],
			);
		}),
	);

	it.effect("omits --tag and --access when not given", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()));
			yield* publish(h);
			assert.deepStrictEqual(argsOf(h.spawns[1]), [
				"publish",
				TARBALL,
				"--provenance",
				"--registry",
				REGISTRY,
				"--no-git-checks",
			]);
		}),
	);

	it.effect("resolves a relative tarball path before the working directory moves", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()));
			yield* publishAt(h, "/work/../work/./pkg-1.0.0.tgz");
			assert.strictEqual(argsOf(h.spawns[1])[1], TARBALL);
		}),
	);

	it.effect("runs both pnpm commands in a temporary directory holding only a pnpm-workspace.yaml and the npmrc", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()));
			yield* publish(h);
			const dir = h.spawns[1]?.cwd;
			assert.isDefined(dir);
			assert.isTrue(dir?.startsWith("/tmp/"), `cwd ${dir} is not a temporary directory`);
			assert.strictEqual(h.spawns[0]?.cwd, dir, "the version check runs where the publish runs");
			assert.deepStrictEqual(h.seen[0]?.entries, ["npmrc", "pnpm-workspace.yaml"]);
		}),
	);

	for (const [name, credential, line] of [
		["token", TOKEN, `//npm.pkg.github.com/:_authToken=${SECRET}\n`],
		[
			"basic",
			{ kind: "basic", encoded: Redacted.make("dXNlcjpwYXNz") } satisfies PublishCredential,
			"//npm.pkg.github.com/:_auth=dXNlcjpwYXNz\n",
		],
		[
			"workload",
			workloadCredential({
				audience: "https://registry.test",
				prefix: "pnpr_workload_",
				identityToken: Redacted.make("hdr.payload.sig"),
			}),
			"//npm.pkg.github.com/:_authToken=pnpr_workload_hdr.payload.sig\n",
		],
	] as const) {
		it.effect(`the npmrc holds exactly the one ${name} credential line, and argv never holds it`, () =>
			Effect.gen(function* () {
				const h = harness(yield* tarballOf(manifest()));
				yield* publish(h, { credential });
				assert.strictEqual(h.seen[0]?.npmrc, line);
				const value = line.slice(line.indexOf("=") + 1).trim();
				for (const spawn of h.spawns) assert.notInclude(argsOf(spawn).join(" "), value);
			}),
		);
	}

	it.effect(
		"points every config source pnpm reads at the temporary directory, and leaves the Actions identity alone",
		() =>
			Effect.gen(function* () {
				const h = harness(yield* tarballOf(manifest()));
				yield* publish(h);
				for (const spawn of h.spawns) {
					const dir = spawn.cwd ?? "";
					const npmrc = `${dir}/npmrc`;
					const expected: Record<string, string> = { XDG_CONFIG_HOME: dir };
					for (const [name, value] of [
						["userconfig", npmrc],
						["npmrc_auth_file", npmrc],
						["workspace_dir", dir],
					] as const) {
						for (const key of [`npm_config_${name}`, `pnpm_config_${name}`]) {
							expected[key] = value;
							expected[key.toUpperCase()] = value;
						}
					}
					assert.deepStrictEqual(spawn.env, expected);
					assert.notStrictEqual(spawn.extendEnv, false, "the rest of the environment is inherited");
					for (const inherited of ["ACTIONS_ID_TOKEN_REQUEST_URL", "ACTIONS_ID_TOKEN_REQUEST_TOKEN", "NPM_ID_TOKEN"]) {
						assert.isFalse(inherited in (spawn.env ?? {}), `${inherited} is overlaid`);
					}
					assert.isFalse("HOME" in (spawn.env ?? {}), "HOME stays, so a launcher keeps its store");
				}
			}),
	);

	it.effect("removes the temporary directory after a publish succeeds", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()));
			yield* publish(h);
			assert.isDefined(h.seen[0]?.npmrc, "control: the npmrc existed while pnpm ran");
			assert.deepStrictEqual(leftovers(h), []);
		}),
	);

	it.effect("removes the temporary directory after a publish fails, and does not retry it", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()), {
				publish: { exit: 1, stderr: "ERR_PNPM_PROVENANCE_IDENTITY_TOKEN" },
			});
			const error = yield* failWith(h);
			assert.strictEqual(error.kind, "publish");
			// pnpm ran, so the message a release log shows must not send a reader to npm.
			assert.strictEqual(error.tool, "pnpm");
			assert.match(error.message, /^pnpm publish failed/);
			assert.strictEqual(error.exitCode, 1);
			assert.include(error.output ?? "", "ERR_PNPM_PROVENANCE_IDENTITY_TOKEN");
			assert.strictEqual(h.spawns.filter((s) => isPublish(argsOf(s))).length, 1, "exactly one publish");
			assert.deepStrictEqual(leftovers(h), []);
		}),
	);

	it.effect("removes the temporary directory when the publish is interrupted", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()), { publish: { hang: true } });
			const fiber = yield* Effect.forkChild(publish(h));
			while (h.seen.length === 0) yield* Effect.yieldNow;
			assert.lengthOf(leftovers(h), 1, "control: the directory exists while pnpm runs");
			yield* Fiber.interrupt(fiber);
			assert.deepStrictEqual(leftovers(h), []);
		}),
	);

	it.effect("publishes a manifest with no publishConfig, or one holding only access", () =>
		Effect.gen(function* () {
			for (const text of [manifest(), manifest({ publishConfig: { access: "public" } })]) {
				const h = harness(yield* tarballOf(text));
				yield* publish(h);
				assert.strictEqual(h.seen.length, 1);
			}
		}),
	);

	it.effect("refuses publishConfig.registry before running anything, with the URL's credential redacted", () =>
		Effect.gen(function* () {
			const h = harness(
				yield* tarballOf(manifest({ publishConfig: { registry: "https://user:hunter2@other.test/" } })),
			);
			const error = yield* failWith(h);
			assert.strictEqual(error.kind, "registry-override");
			assert.lengthOf(h.spawns, 0);
			assert.include(error.output ?? "", 'publishConfig["registry"]');
			assert.include(error.output ?? "", "other.test");
			assert.notInclude(error.output ?? "", "hunter2");
			assert.notInclude(error.message, "hunter2");
			assert.deepStrictEqual(leftovers(h), []);
		}),
	);

	it.effect("refuses a publishConfig @scope:registry before running anything", () =>
		Effect.gen(function* () {
			const h = harness(
				yield* tarballOf(manifest({ publishConfig: { access: "public", "@acme:registry": "https://other.test/" } })),
			);
			const error = yield* failWith(h);
			assert.strictEqual(error.kind, "registry-override");
			assert.include(error.output ?? "", '"@acme:registry"');
			assert.lengthOf(h.spawns, 0);
		}),
	);

	it.effect("fails manifest when the tarball holds no package/package.json, or is missing, and runs nothing", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest(), "package/README.md"));
			assert.strictEqual((yield* failWith(h)).kind, "manifest");
			assert.strictEqual((yield* Effect.flip(publishAt(h, "/work/missing.tgz"))).kind, "manifest");
			assert.lengthOf(h.spawns, 0);
		}),
	);

	it.effect("fails manifest when the archive is not a tarball, or its package.json is not JSON", () =>
		Effect.gen(function* () {
			for (const bytes of [encoder.encode("not a tarball at all"), yield* tarballOf("{ not json")]) {
				const h = harness(bytes);
				const error = yield* failWith(h);
				assert.strictEqual(error.kind, "manifest");
				assert.lengthOf(h.spawns, 0);
			}
		}),
	);

	for (const [name, version] of [
		["below the floor", { stdout: "12.29.0\n" }],
		["unparseable", { stdout: "not a version\n" }],
		// A version on stdout does not rescue a failed run.
		["a failed version check", { exit: 1, stdout: "12.30.1\n", stderr: "boom" }],
	] as const) {
		it.effect(`fails pnpm-version on ${name} and runs no publish`, () =>
			Effect.gen(function* () {
				const h = harness(yield* tarballOf(manifest()), { version });
				const error = yield* failWith(h);
				assert.strictEqual(error.kind, "pnpm-version");
				assert.strictEqual(h.spawns.filter((s) => isPublish(argsOf(s))).length, 0);
				assert.include(error.message, PackagePublish.provenancePnpmFloor);
				if ("exit" in version) assert.strictEqual(error.exitCode, 1);
				assert.deepStrictEqual(leftovers(h), []);
			}),
		);
	}

	it.effect("accepts a pnpm newer than the floor, reading the last line it printed", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()), { version: { stdout: "noise\n13.0.0\n" } });
			const outcome = yield* publish(h);
			assert.strictEqual(outcome.pnpmVersion, "13.0.0");
		}),
	);

	it.effect("runs a pinned pnpm through the launcher, for both the version check and the publish", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()), { local: LocalExec.layerFromLauncher("pnpm") });
			yield* publish(h, { pnpmSpec: "pnpm@12.30.1" });
			assert.deepStrictEqual(
				[h.spawns[0]?.command, ...argsOf(h.spawns[0])],
				["pnpm", "dlx", "pnpm@12.30.1", "--version"],
			);
			assert.deepStrictEqual(argsOf(h.spawns[1]).slice(0, 4), ["dlx", "pnpm@12.30.1", "publish", TARBALL]);
		}),
	);

	it.effect("a pinned pnpm with no launcher fails executor and runs nothing", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()));
			const error = yield* failWith(h, { pnpmSpec: "pnpm@12.30.1" });
			assert.strictEqual(error.kind, "executor");
			assert.strictEqual(error.tool, "pnpm");
			assert.lengthOf(h.spawns, 0);
			assert.deepStrictEqual(leftovers(h), []);
		}),
	);

	it.effect("reports a Sigstore URL pnpm printed", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()), {
				publish: {
					stderr: "Provenance statement published to transparency log: https://search.sigstore.dev/?logIndex=42\n",
				},
			});
			const outcome = yield* publish(h);
			assert.strictEqual(outcome.provenanceUrl, "https://search.sigstore.dev/?logIndex=42");
		}),
	);

	it.effect("the secret reaches no error message, output or span, even when pnpm prints it", () =>
		Effect.gen(function* () {
			const h = harness(yield* tarballOf(manifest()), {
				publish: { exit: 1, stderr: `npm error 401 for token ${SECRET}\n` },
			});
			const { exit, spans } = yield* SpanCapture.run(publish(h));
			assert.isTrue(Exit.isFailure(exit));
			const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
			assert.strictEqual(error?.kind, "publish");
			assert.include(error?.output ?? "", "npm error 401", "control: pnpm's output reached the error");
			assert.notInclude(error?.output ?? "", SECRET);
			assert.notInclude(error?.message ?? "", SECRET);
			assert.notInclude(inspect(exit, { depth: null }), SECRET);
			const span = spans.find((s) => s.name === "effected.npm.PackagePublish.publishWithProvenance");
			assert.isDefined(span);
			assert.strictEqual(span?.attributes.get(Attr.registry), REGISTRY);
			assert.strictEqual(span?.attributes.get(Attr.credentialKind), "token");
			for (const s of spans) {
				for (const value of s.attributes.values()) assert.notInclude(String(value), SECRET);
				assert.notInclude([...s.attributes.values()].map(String), TARBALL);
			}
		}),
	);
});

describe("PackagePublish doubles: publishWithProvenance", () => {
	it.effect("makeTest dies with the not-stubbed defect by default", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				PackagePublish.makeTest().publishWithProvenance(TARBALL, { registry: REGISTRY, credential: TOKEN }),
			);
			assert.isTrue(Exit.hasDies(exit));
			assert.include(
				Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "",
				"publishWithProvenance() was called but not stubbed",
			);
		}),
	);

	it.effect("recording records registry, tag, access, spec and kind, never the secret, then delegates", () =>
		Effect.gen(function* () {
			const recorder = PackagePublish.recording({
				publishWithProvenance: () => Effect.succeed({ pnpmVersion: "12.30.1" }),
			});
			const outcome = yield* Effect.flatMap(service, (p) =>
				p.publishWithProvenance(TARBALL, {
					registry: REGISTRY,
					credential: TOKEN,
					tag: "next",
					access: "restricted",
					pnpmSpec: "pnpm@12.30.1",
				}),
			).pipe(Effect.provide(recorder.layer));
			assert.deepStrictEqual(outcome, { pnpmVersion: "12.30.1" });
			assert.deepStrictEqual(recorder.provenancePublishCalls(), [
				{
					tarballPath: TARBALL,
					registry: REGISTRY,
					tag: "next",
					access: "restricted",
					pnpmSpec: "pnpm@12.30.1",
					kind: "token",
				},
			]);
			assert.notInclude(JSON.stringify(recorder.provenancePublishCalls()), SECRET);
		}),
	);

	it.effect("recording without an override records the call and then dies like makeTest", () =>
		Effect.gen(function* () {
			const recorder = PackagePublish.recording();
			const exit = yield* Effect.exit(
				Effect.flatMap(service, (p) =>
					p.publishWithProvenance(TARBALL, { registry: REGISTRY, credential: TOKEN }),
				).pipe(Effect.provide(recorder.layer)),
			);
			assert.isTrue(Exit.hasDies(exit));
			assert.lengthOf(recorder.provenancePublishCalls(), 1);
		}),
	);
});
