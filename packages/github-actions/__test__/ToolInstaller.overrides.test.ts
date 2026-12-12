// The doubles' overrides for the generic provisioning members: a plain function is accepted, the double runs the
// call's `verify` over its answer, and a stub written against the service's own overloads still compiles. Also the
// recording double's placements.

import { assert, describe, it } from "@effect/vitest";
import { PackageManagerPin } from "@effected/npm";
import { Effect, Exit } from "effect";
import type {
	PackageManagerInstallOptions,
	PackageManagerInstallerTestInstall,
	ProvisionArchiveOptions,
	ProvisionFileOptions,
	ProvisionedFile,
	ToolEntry,
	ToolInstallerShape,
	ToolInstallerTestEntry,
	ToolInstallerTestOverrides,
	ToolInstallerTestProvisionArchive,
	ToolInstallerTestProvisionFile,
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
	verified: false,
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
				verified: false,
				replaced: false,
			});
			assert.deepStrictEqual(calls, [NODE], "the plain function saw the call's options, and no verify");
			assert.deepStrictEqual(checked, [
				{
					directory: "/staged/node",
					binDir: "/staged/node/bin",
					binary: "/staged/node/bin/node",
					hit: false,
					verified: false,
				},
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

	// The recorder runs in the override's body, outside any Effect, so it counts each time the double asks for an
	// eviction, whether or not the eviction then runs.
	const evictionCases: ReadonlyArray<
		readonly [string, { readonly cached?: ReadonlyArray<ToolInstallerTestEntry>; readonly root?: string }]
	> = [
		["without the cache model", {}],
		["over the cache model", { root: "/cache", cached: [] }],
	];
	for (const [label, options] of evictionCases) {
		it.effect(`${label}, a remove override is called only when a hit fails verify`, () =>
			Effect.gen(function* () {
				const removed: Array<readonly [string, string]> = [];
				const hitUnlessReinstall = (call: { readonly tool: string; readonly reinstall?: boolean | undefined }) =>
					Effect.succeed({
						directory: `/d/${call.tool}`,
						binDir: `/d/${call.tool}`,
						binary: `/d/${call.tool}/bin`,
						hit: call.reinstall !== true,
					});
				const installer = ToolInstaller.makeTest(
					{
						provisionFile: hitUnlessReinstall,
						provisionArchive: hitUnlessReinstall,
						remove: (tool, version) => {
							removed.push([tool, version]);
							return Effect.succeed(true);
						},
					},
					options,
				);
				yield* installer.provisionFile(BIOME);
				yield* installer.provisionArchive(NODE);
				assert.deepStrictEqual(removed, [], "no verify: nothing is evicted");
				yield* installer.provisionFile({ ...BIOME, verify: () => Effect.void });
				yield* installer.provisionArchive({ ...NODE, verify: () => Effect.void });
				assert.deepStrictEqual(removed, [], "a passing verify: nothing is evicted");
				const stale = (entry: ToolEntry<string | undefined>) =>
					entry.hit ? Effect.fail("stale" as const) : Effect.void;
				yield* installer.provisionFile({ ...BIOME, verify: stale });
				assert.deepStrictEqual(removed, [["biome", "2.0.0"]]);
				yield* installer.provisionArchive({ ...NODE, verify: stale });
				assert.deepStrictEqual(removed, [
					["biome", "2.0.0"],
					["node", "22.11.0"],
				]);
			}),
		);
	}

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

	it.effect("a member typed as the service's own is handed no verify, and verify runs once, over its answer", () => {
		const seen: Array<boolean> = [];
		let verified = 0;
		// A stub written against the service's own member type, as a `Partial<ToolInstallerShape>` holds it.
		const member: ToolInstallerShape["provisionFile"] = (options) =>
			Effect.sync(() => {
				seen.push(options.verify !== undefined);
				return {
					directory: "/d",
					binDir: "/d",
					binary: `/d/${options.binary}`,
					hit: false,
					verified: false,
					replaced: false,
				};
			});
		const overrides: Partial<ToolInstallerShape> = { provisionFile: member };
		const installer = ToolInstaller.makeTest(overrides);
		return Effect.gen(function* () {
			const provisioned = yield* installer.provisionFile({
				...BIOME,
				verify: () => Effect.sync(() => (verified += 1)),
			});
			assert.deepStrictEqual(seen, [false], "the member never saw the call's verify");
			assert.strictEqual(verified, 1);
			assert.isFalse(provisioned.replaced);
		});
	});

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

	it.effect("calls records every place with its outcome, refused, overridden or placed, and no model check", () => {
		const recording = ToolInstaller.recording(
			{},
			{ root: "/cache", arch: "x64", cached: [{ tool: "bats-support", version: "0.3.0", files: ["load.bash"] }] },
		);
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			yield* installer.place("/cache/bats-support/0.3.0/x64", "/home/u/a");
			const refused = yield* Effect.flip(installer.place("/staged/lib", "/home/u/b"));
			const calls = recording.calls();
			assert.deepStrictEqual(
				calls.map(({ entry, target }) => [entry, target]),
				[
					["/cache/bats-support/0.3.0/x64", "/home/u/a"],
					["/staged/lib", "/home/u/b"],
				],
			);
			assert.isTrue(Exit.isSuccess(calls[0]?.exit ?? Exit.fail(refused)));
			assert.deepStrictEqual(calls[1]?.exit, Exit.fail(refused));
			assert.strictEqual(recording.placements().length, 1, "placements keeps the model's successful places");
		}).pipe(Effect.provide(recording.layer));
	});

	it.effect("a place override, for an entry staged outside any model, is recorded in calls", () => {
		const recording = ToolInstaller.recording({ place: () => Effect.void });
		return Effect.gen(function* () {
			yield* Effect.flatMap(ToolInstaller, (installer) => installer.place("/staged/lib", "/home/u/lib"));
			assert.deepStrictEqual(recording.calls(), [{ entry: "/staged/lib", target: "/home/u/lib", exit: Exit.void }]);
			assert.deepStrictEqual(recording.placements(), []);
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
		Effect.succeed({
			directory: "/d",
			binDir: "/d",
			binary: `/d/${options.binary}`,
			hit: false,
			verified: false,
			replaced: false,
		}),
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

/** A live layer's own members are taken as they are, and wrapped in a plain function too. */
export const serviceMembersAreTaken = (live: ToolInstallerShape) => [
	ToolInstaller.layerTest({ provisionArchive: live.provisionArchive }),
	ToolInstaller.makeTest({ provisionFile: live.provisionFile, provisionArchive: live.provisionArchive }),
	ToolInstaller.recording({ provisionFile: live.provisionFile }),
	ToolInstaller.layerTest({ provisionFile: (options) => live.provisionFile(options) }),
];

/** The named plain types are the overrides' own member types, both ways. */
export const namedTypesAreTheMembers = (
	file: NonNullable<ToolInstallerTestOverrides["provisionFile"]>,
	archive: NonNullable<ToolInstallerTestOverrides["provisionArchive"]>,
	named: readonly [ToolInstallerTestProvisionFile, ToolInstallerTestProvisionArchive],
): readonly [
	ToolInstallerTestProvisionFile,
	ToolInstallerTestProvisionArchive,
	NonNullable<ToolInstallerTestOverrides["provisionFile"]>,
	NonNullable<ToolInstallerTestOverrides["provisionArchive"]>,
] => [file, archive, named[0], named[1]];

/** The named plain types are what a helper returns, and a double takes them. */
export const namedPlainTypesCompile = (
	file: ToolInstallerTestProvisionFile,
	archive: ToolInstallerTestProvisionArchive,
	install: PackageManagerInstallerTestInstall,
) => [
	ToolInstaller.layerTest({ provisionFile: file, provisionArchive: archive }),
	PackageManagerInstaller.layerTest({ install }),
];

/** A helper typed by name answers with a plain lambda, its options contextually typed. */
export const namedArchiveHelper =
	(calls: Array<Omit<ProvisionArchiveOptions, "verify">>): ToolInstallerTestProvisionArchive =>
	(options) =>
		Effect.sync(() => {
			calls.push(options);
			return freshEntry(options);
		});

// silk-action's two sites from before its round 10 adoption, verbatim but for its local names.

type SilkProvisionCall = ProvisionArchiveOptions<unknown, unknown>;

/** Its `recordingArchive`: two generic overloads, returned as the service's own member type. */
const silkRecordingArchive = (
	calls: Array<SilkProvisionCall>,
	answer: (options: SilkProvisionCall) => ProvisionedFile | ToolInstallerError,
): ToolInstallerShape["provisionArchive"] => {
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
		options: SilkProvisionCall,
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError> {
		return Effect.suspend(() => {
			calls.push(options);
			const staged = answer(options);
			return staged instanceof ToolInstallerError ? Effect.fail(staged) : Effect.succeed(staged);
		});
	}
	return provisionArchive;
};

/** The TS2322 site: the overloaded recorder, with a service-typed `provisionFile` spread in or not. */
export const silkOverloadedRecorderCompiles = (
	calls: Array<SilkProvisionCall>,
	answer: (options: SilkProvisionCall) => ProvisionedFile | ToolInstallerError,
	file: ToolInstallerShape["provisionFile"] | undefined,
) =>
	ToolInstaller.layerTest({
		provisionArchive: silkRecordingArchive(calls, answer),
		...(file === undefined ? {} : { provisionFile: file }),
	});

/** The TS2379 site: a parameter typed `Partial<ToolInstallerShape>`, defaulted, handed to `layerTestOnDisk`. */
export const silkPartialShapeCompiles = (
	entries: ReadonlyArray<ToolInstallerTestEntry>,
	overrides: Partial<ToolInstallerShape> = {},
	installs: ReadonlyArray<ToolInstallerTestEntry> = [],
) => ToolInstaller.layerTestOnDisk(overrides, { cached: entries, installs, root: "/tmp/seeded" });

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
export const wrongOverridesAreRejected = (live: ToolInstallerShape) => [
	ToolInstaller.makeTest({
		// @ts-expect-error -- a plain member beside a service-typed one matches neither signature
		provisionFile: (options: Omit<ProvisionFileOptions, "verify">) =>
			Effect.succeed({ directory: "/d", binDir: "/d", binary: `/d/${options.binary}`, hit: false }),
		provisionArchive: live.provisionArchive,
	}),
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
