// The doubles' overrides for the generic provisioning members: a plain function is accepted, the double runs the
// call's `verify` over its answer, and a stub written against the service's own overloads still compiles. Also the
// recording double's placements.

import { assert, describe, it } from "@effect/vitest";
import { PackageManagerPin } from "@effected/npm";
import { Effect, Exit } from "effect";
import type {
	PackageManagerInstallOptions,
	ProvisionArchiveOptions,
	ProvisionFileOptions,
	ProvisionedFile,
	ToolEntry,
	ToolInstallerShape,
	ToolInstallerTestOverrides,
} from "../src/index.js";
import {
	CachedPackageManager,
	PackageManagerInstaller,
	PackageManagerInstallerError,
	ToolInstaller,
	ToolInstallerError,
} from "../src/index.js";

const NODE = {
	tool: "node",
	version: "22.11.0",
	url: "https://example.test/node.tar.gz",
	format: "tar",
	subdirectory: "node-v22.11.0-linux-x64/bin",
	binary: "node",
} as const;

const BIOME = { tool: "biome", version: "2.0.0", url: "https://example.test/biome", binary: "biome" } as const;

/** A fresh-install answer for `options`, as a test's plain function would build it. */
const freshEntry = (options: Pick<ProvisionArchiveOptions, "tool" | "binary">): ToolEntry<string | undefined> => ({
	directory: `/staged/${options.tool}`,
	binDir: `/staged/${options.tool}/bin`,
	binary: options.binary === undefined ? undefined : `/staged/${options.tool}/bin/${options.binary}`,
	hit: false,
});

describe("ToolInstaller doubles: plain provisioning overrides", () => {
	it.effect("a plain provisionArchive records options without verify, and verify runs over its answer", () => {
		const calls: Array<ProvisionArchiveOptions> = [];
		const checked: Array<ToolEntry> = [];
		const installer = ToolInstaller.makeTest({
			provisionArchive: (options) =>
				Effect.sync(() => {
					calls.push(options);
					return freshEntry(options);
				}),
		});
		return Effect.gen(function* () {
			const provisioned = yield* installer.provisionArchive({
				...NODE,
				verify: (entry) => Effect.sync(() => checked.push(entry)),
			});
			assert.deepStrictEqual(provisioned, {
				directory: "/staged/node",
				binDir: "/staged/node/bin",
				binary: "/staged/node/bin/node",
				hit: false,
				replaced: false,
			});
			assert.deepStrictEqual(calls, [NODE], "the plain function saw the call's options, and no verify");
			assert.deepStrictEqual(checked, [
				{ directory: "/staged/node", binDir: "/staged/node/bin", binary: "/staged/node/bin/node", hit: false },
			]);
		});
	});

	it.effect("a fresh answer failing verify fails the call with verify's own error", () =>
		Effect.gen(function* () {
			const installer = ToolInstaller.makeTest({
				provisionFile: (options) =>
					Effect.succeed({ directory: "/staged", binDir: "/staged", binary: `/staged/${options.binary}`, hit: false }),
			});
			const error = yield* Effect.flip(
				installer.provisionFile({ ...BIOME, verify: () => Effect.fail("wrong version" as const) }),
			);
			assert.strictEqual(error, "wrong version");
		}),
	);

	it.effect(
		"a hit failing verify is evicted through remove and asked for again with reinstall, answered replaced",
		() => {
			const reinstalls: Array<boolean | undefined> = [];
			const removed: Array<string> = [];
			const installer = ToolInstaller.makeTest({
				provisionArchive: (options) =>
					Effect.sync(() => {
						reinstalls.push(options.reinstall);
						// The answer's own `replaced` is ignored: the double sets it from what verify did.
						return { ...freshEntry(options), hit: options.reinstall !== true, replaced: false };
					}),
				remove: (tool, version) => Effect.sync(() => removed.push(`${tool}@${version}`)).pipe(Effect.as(true)),
			});
			return Effect.gen(function* () {
				const provisioned = yield* installer.provisionArchive({
					...NODE,
					verify: (entry) => (entry.hit ? Effect.fail("stale" as const) : Effect.void),
				});
				assert.deepStrictEqual(reinstalls, [undefined, true]);
				assert.deepStrictEqual(removed, ["node@22.11.0"]);
				assert.isTrue(provisioned.replaced);
				assert.isFalse(provisioned.hit);
			});
		},
	);

	it.effect("without a remove override or a cache model, a failing hit evicts nothing and still reinstalls", () =>
		Effect.gen(function* () {
			let calls = 0;
			const installer = ToolInstaller.makeTest({
				provisionFile: (options) =>
					Effect.sync(() => {
						calls += 1;
						return { directory: "/d", binDir: "/d", binary: `/d/${options.binary}`, hit: options.reinstall !== true };
					}),
			});
			const provisioned = yield* installer.provisionFile({
				...BIOME,
				verify: (entry) => (entry.hit ? Effect.fail("stale" as const) : Effect.void),
			});
			assert.strictEqual(calls, 2);
			assert.isTrue(provisioned.replaced);
		}),
	);

	it.effect("over the cache model, a plain override still wins and verify evicts through the model", () =>
		Effect.gen(function* () {
			const installer = ToolInstaller.makeTest(
				{
					provisionFile: (options) =>
						Effect.succeed({ directory: "/d", binDir: "/d", binary: `/d/${options.binary}`, hit: true }),
				},
				{ root: "/cache", arch: "x64", cached: [{ tool: "biome", version: "2.0.0", files: ["biome"] }] },
			);
			const exit = yield* Effect.exit(
				installer.provisionFile({ ...BIOME, verify: () => Effect.fail("always" as const) }),
			);
			assert.deepStrictEqual(exit, Exit.fail("always" as const));
			assert.isTrue((yield* installer.find("biome", "2.0.0"))._tag === "None", "the model evicted the entry");
		}),
	);

	it.effect("an unstubbed provisioning member still dies naming itself", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(ToolInstaller.makeTest().provisionArchive(NODE));
			assert.isTrue(Exit.hasDies(exit));
		}),
	);
});

describe("ToolInstaller.recording", () => {
	it.effect("records each successful place with its tool and version, a failed one not at all", () => {
		const recording = ToolInstaller.recording(
			{ download: () => Effect.succeed("/downloaded") },
			{ root: "/cache", arch: "x64", cached: [{ tool: "bats-support", version: "0.3.0", files: ["load.bash"] }] },
		);
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			yield* installer.place("/cache/bats-support/0.3.0/x64", "/home/u/.local/share/bats-support");
			// An entry the double installed is placed as a seeded one is.
			const installed = yield* installer.provisionArchive({
				tool: "bats-mock",
				version: "1.2.5",
				url: "https://example.test/bats-mock.tgz",
				format: "tar",
				requires: ["stub.bash"],
			});
			yield* installer.place(installed.directory, "/home/u/.local/share/bats-mock");
			const error = yield* Effect.flip(installer.place("/cache/other/1/x64", "/home/u/.local/share/other"));
			assert.strictEqual(error.reason, "placeFailed");
			assert.deepStrictEqual(recording.placements(), [
				{
					tool: "bats-support",
					version: "0.3.0",
					entry: "/cache/bats-support/0.3.0/x64",
					target: "/home/u/.local/share/bats-support",
				},
				{
					tool: "bats-mock",
					version: "1.2.5",
					entry: "/cache/bats-mock/1.2.5/x64",
					target: "/home/u/.local/share/bats-mock",
				},
			]);
		}).pipe(Effect.provide(recording.layer));
	});

	it.effect("the model is on with no cached entries: place fails placeFailed and records nothing", () => {
		const recording = ToolInstaller.recording();
		return Effect.gen(function* () {
			const error = yield* Effect.flip(Effect.flatMap(ToolInstaller, (installer) => installer.place("/a", "/b")));
			assert.strictEqual(error.reason, "placeFailed");
			assert.deepStrictEqual(recording.placements(), []);
		}).pipe(Effect.provide(recording.layer));
	});
});

describe("PackageManagerInstaller doubles: a plain install override", () => {
	const answer = (pin: PackageManagerPin) =>
		CachedPackageManager.make({
			name: pin.name,
			version: pin.version.toString(),
			directory: "/d",
			binDir: "/d/.bin",
			bins: {},
		});

	it.effect("without the cache model, verify runs over the override's answer as a fresh install", () => {
		const seen: Array<PackageManagerInstallOptions | undefined> = [];
		const checked: Array<boolean> = [];
		const installer = PackageManagerInstaller.makeTest({
			install: (pin, options) =>
				Effect.sync(() => {
					seen.push(options);
					return answer(pin);
				}),
		});
		return Effect.gen(function* () {
			const pin = yield* PackageManagerPin.parse("pnpm@12.10.1");
			yield* installer.install(pin, {
				requireIntegrity: false,
				verify: (entry) => Effect.sync(() => checked.push(entry.hit)),
			});
			assert.deepStrictEqual(seen, [{ requireIntegrity: false }], "the override is handed the options without verify");
			assert.deepStrictEqual(checked, [false]);
			const error = yield* Effect.flip(installer.install(pin, { verify: () => Effect.fail("wrong" as const) }));
			assert.strictEqual(error, "wrong");
		});
	});

	it.effect("an unstubbed install still dies", () =>
		Effect.gen(function* () {
			const pin = yield* PackageManagerPin.parse("pnpm@12.10.1");
			assert.isTrue(Exit.hasDies(yield* Effect.exit(PackageManagerInstaller.makeTest().install(pin))));
		}),
	);
});

// Compile-time pins. These functions are never run: the typecheck is the test.

/** What a consumer naturally writes: plain, non-generic functions over the default options. */
export const plainOverridesCompile = (): ToolInstallerTestOverrides => ({
	provisionFile: (options: ProvisionFileOptions): Effect.Effect<ProvisionedFile, ToolInstallerError> =>
		Effect.succeed({ directory: "/d", binDir: "/d", binary: `/d/${options.binary}`, hit: false, replaced: false }),
	provisionArchive: (
		options: ProvisionArchiveOptions,
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError> =>
		Effect.succeed({ ...freshEntry(options), replaced: false }),
});

/** silk-action's recorder from before its round 9 adoption, verbatim: generic in the options it records. */
const recorded =
	<O>(calls: Array<O>, answer: (options: O) => ProvisionedFile | ToolInstallerError) =>
	(options: O) =>
		Effect.suspend(() => {
			calls.push(options);
			const result = answer(options);
			return result instanceof ToolInstallerError ? Effect.fail(result) : Effect.succeed(result);
		});

/** Its two override sites, as originally written, compile again (the answers carry the new `ProvisionedFile` fields). */
export const originalRecorderCompiles = (
	archiveCalls: Array<ProvisionArchiveOptions>,
	archiveAnswer: (options: ProvisionArchiveOptions) => ProvisionedFile | ToolInstallerError,
	fileCalls: Array<ProvisionFileOptions>,
	fileAnswer: (options: ProvisionFileOptions) => ProvisionedFile | ToolInstallerError,
) =>
	ToolInstaller.layerTest({
		provisionArchive: recorded(archiveCalls, archiveAnswer),
		provisionFile: recorded(fileCalls, fileAnswer),
	});

/** A recorder over the widest options (`ProvisionArchiveOptions<unknown, unknown>`), as silk-action keeps its calls. */
export const widestOptionsCompile = (calls: Array<ProvisionArchiveOptions<unknown, unknown>>) =>
	ToolInstaller.layerTest({
		provisionArchive: (options: ProvisionArchiveOptions<unknown, unknown>) =>
			Effect.sync(() => {
				calls.push(options);
				return freshEntry(options);
			}),
	});

/** A stub written against the service's own overloads, as silk-action's round 9 adoption wrote it, still compiles. */
export const overloadedStubCompiles = (): ToolInstallerShape["provisionArchive"] => {
	function provisionArchive<E, R>(
		options: ProvisionArchiveOptions<E, R, string> & { readonly binary: string },
	): Effect.Effect<ProvisionedFile, ToolInstallerError>;
	function provisionArchive<E, R>(
		options: ProvisionArchiveOptions<E, R, undefined> & {
			readonly binary?: undefined;
			readonly requires: readonly [string, ...Array<string>];
		},
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError>;
	function provisionArchive(
		options: ProvisionArchiveOptions<unknown, unknown>,
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError> {
		return Effect.succeed({ ...freshEntry(options), replaced: false });
	}
	ToolInstaller.layerTest({ provisionArchive });
	return provisionArchive;
};

/** A member whose answer carries verify's error and requirements, such as a live layer's, is not: wrap it instead. */
export const serviceMembersAreWrapped = (live: ToolInstallerShape) => [
	// @ts-expect-error -- the answer's error and requirements are verify's, which the double never hands on
	ToolInstaller.layerTest({ provisionArchive: live.provisionArchive }),
	ToolInstaller.layerTest({ provisionFile: (options) => live.provisionFile(options) }),
];

/** The package-manager override silk-action wrote before its round 9 adoption, inline, with no type parameters. */
export const inlineInstallCompiles = (calls: Array<{ readonly options: PackageManagerInstallOptions | undefined }>) =>
	PackageManagerInstaller.layerTest({
		install: (pin, options) =>
			Effect.suspend(() => {
				calls.push({ options });
				return Effect.succeed(
					CachedPackageManager.make({
						name: pin.name,
						version: pin.version.toString(),
						directory: "/d",
						binDir: "/d/.bin",
						bins: {},
					}),
				);
			}),
	});

/** Wrong overrides are rejected. */
export const wrongOverridesAreRejected = () => [
	ToolInstaller.makeTest({
		// @ts-expect-error -- the options are not a provisioning call's
		provisionFile: (options: { readonly url: number }) =>
			Effect.succeed({ directory: "/d", binDir: "/d", binary: `${options.url}`, hit: false }),
	}),
	ToolInstaller.makeTest({
		// @ts-expect-error -- the answer is not a ToolEntry: no `hit`
		provisionArchive: () => Effect.succeed({ directory: "/d", binDir: "/d", binary: "/d/node" }),
	}),
	ToolInstaller.makeTest({
		// @ts-expect-error -- the failure is not a ToolInstallerError
		provisionFile: () => Effect.fail("not an installer error" as const),
	}),
	ToolInstaller.makeTest({
		// @ts-expect-error -- a provisionFile answer must carry the binary's path
		provisionFile: () => Effect.succeed({ directory: "/d", binDir: "/d", binary: undefined, hit: false }),
	}),
	PackageManagerInstaller.makeTest({
		// @ts-expect-error -- the failure is not a PackageManagerInstallerError
		install: () => Effect.fail(new ToolInstallerError({ reason: "placeFailed", subject: "/x" })),
	}),
	PackageManagerInstaller.makeTest({
		install: (pin) =>
			Effect.fail(
				new PackageManagerInstallerError({ reason: "downloadFailed", name: pin.name, version: pin.version.toString() }),
			),
	}),
];
