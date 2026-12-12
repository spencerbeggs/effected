import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, Layer, Option, PlatformError } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import { ActionEnvironment, ToolInstaller, ToolInstallerError } from "../src/index.js";

/** The cache root and the arch segment `ActionEnvironment.layerTest` implies (`RUNNER_ARCH: "X64"`). */
const ROOT = "/cache";
const ENTRY = `${ROOT}/biome/2.0.0/x64`;

/** An HTTP client that answers every request with `body`, counting the requests. */
const serving = (body: string) => {
	let requests = 0;
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				requests += 1;
				return HttpClientResponse.fromWeb(request, new Response(body, { status: 200 }));
			}),
		),
	);
	return { layer, requests: () => requests };
};

/** The live installer over a memory volume: no network but `http`, and no subprocess at all. */
const live = (handle: MemoryFileSystemHandle, http: Layer.Layer<HttpClient.HttpClient> = serving("").layer) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: ROOT, RUNNER_TEMP: "/runner-temp", RUNNER_OS: "Linux" }),
				handle.layer,
				http,
				Layer.succeed(
					ChildProcessSpawner.ChildProcessSpawner,
					ChildProcessSpawner.make(() => Effect.die(new Error("no subprocess is expected"))),
				),
			),
		),
	);

const remove = Effect.flatMap(ToolInstaller, (installer) => installer.remove("biome", "2.0.0"));

describe("ToolInstaller.remove", () => {
	it.effect("evicts an entry and its .complete marker, answering true, and find then misses", () => {
		const handle = MemoryFileSystem.makeSync({
			[`${ENTRY}/biome`]: "old",
			[`${ENTRY}/nested/lib.so`]: "x",
			[`${ENTRY}.complete`]: "",
			[`${ROOT}/biome/1.0.0/x64/biome`]: "other version",
		});
		return Effect.gen(function* () {
			assert.isTrue(yield* remove);
			assert.isTrue(
				Option.isNone(yield* Effect.flatMap(ToolInstaller, (installer) => installer.find("biome", "2.0.0"))),
			);
			assert.isFalse(handle.volume.has(ENTRY));
			assert.isFalse(handle.volume.has(`${ENTRY}.complete`));
			// Nothing else in the cache moved, and the renamed tree did not stay behind.
			assert.deepStrictEqual(handle.volume.paths(), [`${ROOT}/biome/1.0.0/x64/biome`]);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("an absent entry is false, not an error, and a stray marker still goes", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}.complete`]: "" });
		return Effect.gen(function* () {
			assert.isFalse(yield* remove);
			assert.isFalse(handle.volume.has(`${ENTRY}.complete`));
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("an entry that is a link is removed as a link: its target is left alone", () => {
		const handle = MemoryFileSystem.makeSync({
			"/elsewhere/biome": "foreign",
			[ENTRY]: MemoryFileSystem.symlink("/elsewhere"),
		});
		return Effect.gen(function* () {
			assert.isTrue(yield* remove);
			assert.isFalse(handle.volume.has(ENTRY));
			assert.strictEqual(handle.volume.text("/elsewhere/biome"), "foreign");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a rename the filesystem refuses fails cacheFailed naming the entry, and the entry stays whole", () => {
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "rename",
			pathOrDescriptor: ENTRY,
		});
		const handle = MemoryFileSystem.makeSync(
			{ [`${ENTRY}/biome`]: "old" },
			{ faults: { rename: (from) => (from === ENTRY ? Effect.fail(denied) : undefined) } },
		);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(remove);
			assert.instanceOf(error, ToolInstallerError);
			assert.strictEqual(error.reason, "cacheFailed");
			assert.strictEqual(error.subject, ENTRY);
			assert.strictEqual(handle.volume.text(`${ENTRY}/biome`), "old");
			// The reserved staging directory is removed on the failure path too.
			assert.deepStrictEqual(handle.volume.paths(), [`${ENTRY}/biome`]);
		}).pipe(Effect.provide(live(handle)));
	});
});

describe("provision* with reinstall", () => {
	const options = { tool: "biome", version: "2.0.0", url: "https://downloads.test/biome", binary: "biome" };

	it.effect("without it a hit holding the binary is answered and nothing downloads", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "old" });
		const http = serving("new");
		return Effect.gen(function* () {
			const provisioned = yield* Effect.flatMap(ToolInstaller, (installer) => installer.provisionFile(options));
			assert.strictEqual(provisioned.directory, ENTRY);
			assert.strictEqual(http.requests(), 0);
			assert.strictEqual(handle.volume.text(`${ENTRY}/biome`), "old");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("with it the hit is installed over: one download, and the entry holds the new binary", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "old", [`${ENTRY}/stale.txt`]: "stale" });
		const http = serving("new");
		return Effect.gen(function* () {
			const provisioned = yield* Effect.flatMap(ToolInstaller, (installer) =>
				installer.provisionFile({ ...options, reinstall: true }),
			);
			assert.strictEqual(provisioned.directory, ENTRY);
			assert.strictEqual(http.requests(), 1);
			assert.strictEqual(handle.volume.text(`${ENTRY}/biome`), "new");
			assert.isFalse(handle.volume.has(`${ENTRY}/stale.txt`), "the old entry was replaced, not merged into");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("provisionArchive skips the hit check too, so a hit reaches the download", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "old" });
		const http = serving("not an archive");
		return Effect.gen(function* () {
			// The download is the observable: the archive then fails to extract, because no subprocess runs here.
			const exit = yield* Effect.exit(
				Effect.flatMap(ToolInstaller, (installer) =>
					installer.provisionArchive({ ...options, format: "tar", reinstall: true }),
				),
			);
			assert.strictEqual(exit._tag, "Failure");
			assert.strictEqual(http.requests(), 1);
			// A failed reinstall leaves the old entry in place.
			assert.strictEqual(handle.volume.text(`${ENTRY}/biome`), "old");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});
});

describe("the test double", () => {
	it.effect("remove dies unstubbed, like every other member", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(remove);
			assert.strictEqual(exit._tag, "Failure");
		}).pipe(Effect.provide(ToolInstaller.layerTest())),
	);

	it.effect("the cache model evicts on remove: find misses after, and a provision reinstalls", () => {
		let downloads = 0;
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const file = { tool: "biome", version: "2.0.0", url: "https://d.test/b", binary: "biome" };
			yield* installer.provisionFile(file);
			assert.strictEqual(downloads, 0, "a seeded entry holding the binary is a hit");
			assert.isTrue(yield* installer.remove("biome", "2.0.0"));
			assert.isFalse(yield* installer.remove("biome", "2.0.0"), "a second remove finds nothing");
			assert.isTrue(Option.isNone(yield* installer.find("biome", "2.0.0")));
			yield* installer.provisionFile(file);
			assert.strictEqual(downloads, 1);
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTest(
					{
						download: () =>
							Effect.sync(() => {
								downloads += 1;
								return "/tmp/download";
							}),
					},
					{ cached: [{ tool: "biome", version: "2.0.0", files: ["biome"] }] },
				),
			),
		);
	});

	it.effect("reinstall takes the install path over a seeded hit", () => {
		let downloads = 0;
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			yield* installer.provisionArchive({
				tool: "node",
				version: "22.11.0",
				url: "https://d.test/node.tgz",
				format: "tar",
				binary: "node",
				subdirectory: "node-v22.11.0-linux-x64/bin",
				reinstall: true,
			});
			assert.strictEqual(downloads, 1);
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTest(
					{
						download: () =>
							Effect.sync(() => {
								downloads += 1;
								return "/tmp/download";
							}),
					},
					{ cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"] }] },
				),
			),
		);
	});

	it.effect("an entry's directory moves it for cachePath, find and provision alike; other entries keep the root", () =>
		Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			assert.strictEqual(installer.cachePath("node", "22.11.0"), "/made/by/the/test");
			assert.deepStrictEqual(yield* installer.find("node", "22.11.0"), Option.some("/made/by/the/test"));
			const provisioned = yield* installer.provisionArchive({
				tool: "node",
				version: "22.11.0",
				url: "https://d.test/node.tgz",
				format: "tar",
				binary: "node",
				subdirectory: "node-v22.11.0-linux-x64/bin",
			});
			assert.deepStrictEqual(provisioned, {
				directory: "/made/by/the/test",
				binDir: "/made/by/the/test/bin",
				binary: "/made/by/the/test/bin/node",
				hit: true,
				verified: false,
				replaced: false,
			});
			assert.strictEqual(installer.cachePath("bun", "1.0.0"), "/root/bun/1.0.0/arm64");
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTest(
					{},
					{
						root: "/root",
						arch: "arm64",
						cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"], directory: "/made/by/the/test" }],
					},
				),
			),
		),
	);
});

describe("ToolInstaller.place over a memory volume", () => {
	/** Every path under a `.place-*` directory: what a failed place must not leave beside its target. */
	const placeLeftovers = (handle: MemoryFileSystemHandle) =>
		handle.volume.paths().filter((path) => path.includes("/.place-"));

	it.effect("a copy refused only on the way in renames the old target back", () => {
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "rename",
			pathOrDescriptor: "/home/u/lib/bats-mock",
		});
		let renames = 0;
		const handle = MemoryFileSystem.makeSync(
			{ [`${ENTRY}/biome`]: "tool", "/home/u/lib/bats-mock/old.bash": "old" },
			// The first rename (the old target, aside) goes through; the second (the copy, in) is refused.
			{ faults: { rename: () => (++renames === 2 ? Effect.fail(denied) : undefined) } },
		);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				Effect.flatMap(ToolInstaller, (installer) => installer.place(ENTRY, "/home/u/lib/bats-mock")),
			);
			assert.strictEqual(error.reason, "placeFailed");
			assert.strictEqual(renames, 3, "aside, in (refused), back");
			assert.strictEqual(handle.volume.text("/home/u/lib/bats-mock/old.bash"), "old");
			assert.deepStrictEqual(placeLeftovers(handle), []);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect(
		"a rename the filesystem refuses is placeFailed naming the target; the old target and no staging remain",
		() => {
			const denied = PlatformError.systemError({
				_tag: "PermissionDenied",
				module: "FileSystem",
				method: "rename",
				pathOrDescriptor: "/home/u/lib/bats-mock",
			});
			const handle = MemoryFileSystem.makeSync(
				{ [`${ENTRY}/biome`]: "tool", "/home/u/lib/bats-mock/old.bash": "old" },
				{ faults: { rename: () => Effect.fail(denied) } },
			);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(
					Effect.flatMap(ToolInstaller, (installer) => installer.place(ENTRY, "/home/u/lib/bats-mock")),
				);
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "placeFailed");
				assert.strictEqual(error.subject, "/home/u/lib/bats-mock");
				assert.strictEqual(error.cause, denied);
				// Every rename is refused here, the move aside included, so the old target never left.
				assert.strictEqual(handle.volume.text("/home/u/lib/bats-mock/old.bash"), "old");
				assert.deepStrictEqual(placeLeftovers(handle), [], "the staged copy is removed on the failure path");
			}).pipe(Effect.provide(live(handle)));
		},
	);

	it.effect(
		"an interruption between moving the old target aside and renaming the copy in leaves a whole target",
		() => {
			const target = "/home/u/lib/bats-mock";
			// The move aside takes effect, then the call parks: an interruption delivered now lands between the two renames.
			const movedAside = Deferred.makeUnsafe<void>();
			const release = Deferred.makeUnsafe<void>();
			const handle = MemoryFileSystem.makeSync(
				{ [`${ENTRY}/biome`]: "tool", [`${target}/old.bash`]: "old" },
				{
					faults: (base) => ({
						rename: (from, to) =>
							from === target
								? base
										.rename(from, to)
										.pipe(
											Effect.andThen(Deferred.succeed(movedAside, undefined)),
											Effect.andThen(Deferred.await(release)),
										)
								: undefined,
					}),
				},
			);
			return Effect.gen(function* () {
				const placing = yield* Effect.forkChild(
					Effect.flatMap(ToolInstaller, (installer) => installer.place(ENTRY, target)),
				);
				yield* Deferred.await(movedAside);
				// The interruption is sent before the parked rename may finish, and is awaited after.
				const interrupting = yield* Effect.forkChild(Fiber.interrupt(placing), { startImmediately: true });
				yield* Deferred.succeed(release, undefined);
				yield* Fiber.join(interrupting);
				// Once the old target has moved aside, the swap finishes: the copy is in, the old one gone, nothing beside it.
				assert.strictEqual(handle.volume.text(`${target}/biome`), "tool");
				assert.isFalse(handle.volume.has(`${target}/old.bash`));
				assert.deepStrictEqual(placeLeftovers(handle), []);
			}).pipe(Effect.provide(live(handle)));
		},
	);

	it.effect("a leftover from a place whose rename back failed is swept by the next place of that target", () => {
		const target = "/home/u/lib/bats-mock";
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "rename",
			pathOrDescriptor: target,
		});
		let renames = 0;
		let faulty = true;
		const handle = MemoryFileSystem.makeSync(
			{
				[`${ENTRY}/biome`]: "tool",
				[`${target}/old.bash`]: "old",
				// Not this target's: a sibling target's staging, the legacy unattributed spelling, and an unrelated name.
				"/home/u/lib/.place-bats-mock-x-abc123/keep": "sibling",
				"/home/u/lib/.place-abc123/keep": "legacy",
				"/home/u/lib/.place-bats-mock-/keep": "no suffix",
				"/home/u/lib/bats-mock-1/keep": "unrelated",
			},
			// The copy cannot go in, and the old target cannot come back: it stays aside.
			{ faults: { rename: () => (faulty && ++renames >= 2 ? Effect.fail(denied) : undefined) } },
		);
		const place = Effect.flatMap(ToolInstaller, (installer) => installer.place(ENTRY, target));
		return Effect.gen(function* () {
			const error = yield* Effect.flip(place);
			assert.strictEqual(error.reason, "placeFailed");
			const stranded = placeLeftovers(handle).filter((path) => path.endsWith("/old.bash"));
			assert.lengthOf(stranded, 1, "the old target is stranded aside, under this target's own prefix");
			assert.match(stranded[0] ?? "", /^\/home\/u\/lib\/\.place-bats-mock-[A-Za-z0-9]+\/old\.bash$/);
			faulty = false;
			yield* place;
			assert.strictEqual(handle.volume.text(`${target}/biome`), "tool");
			assert.deepStrictEqual(placeLeftovers(handle), [
				"/home/u/lib/.place-abc123/keep",
				"/home/u/lib/.place-bats-mock-/keep",
				"/home/u/lib/.place-bats-mock-x-abc123/keep",
			]);
			assert.isTrue(handle.volume.has("/home/u/lib/bats-mock-1/keep"));
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a place that fails sweeps nothing", () => {
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "copy",
			pathOrDescriptor: ENTRY,
		});
		const handle = MemoryFileSystem.makeSync(
			{ [`${ENTRY}/biome`]: "tool", "/home/u/lib/.place-bats-mock-abc123/old.bash": "old" },
			{ faults: { copy: () => Effect.fail(denied) } },
		);
		return Effect.gen(function* () {
			yield* Effect.flip(Effect.flatMap(ToolInstaller, (installer) => installer.place(ENTRY, "/home/u/lib/bats-mock")));
			assert.strictEqual(handle.volume.text("/home/u/lib/.place-bats-mock-abc123/old.bash"), "old");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a copy the filesystem refuses leaves the old target as it was", () => {
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "copy",
			pathOrDescriptor: ENTRY,
		});
		const handle = MemoryFileSystem.makeSync(
			{ [`${ENTRY}/biome`]: "tool", "/home/u/lib/bats-mock/old.bash": "old" },
			{ faults: { copy: () => Effect.fail(denied) } },
		);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				Effect.flatMap(ToolInstaller, (installer) => installer.place(ENTRY, "/home/u/lib/bats-mock")),
			);
			assert.strictEqual(error.reason, "placeFailed");
			assert.strictEqual(handle.volume.text("/home/u/lib/bats-mock/old.bash"), "old");
			assert.deepStrictEqual(placeLeftovers(handle), []);
		}).pipe(Effect.provide(live(handle)));
	});
});
