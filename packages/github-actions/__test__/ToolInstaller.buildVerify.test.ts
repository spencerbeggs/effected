// `ToolInstaller.provisionBuild` called with neither a `binary` nor `requires`, and its `verify`: the three endings
// (pass, a typed failure that evicts and rebuilds once, a `VerifyInconclusive` that fails and keeps the entry), a
// rebuild after a failed `verify` that removes the entry rather than putting it back, and a build that restores a
// record of its own. Also the `VerifyInconclusive` pass-through `provisionFile` and `provisionArchive` share. The live
// layer runs over a memory volume with no subprocess.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Data, Effect, FileSystem, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import type { ToolEntry } from "../src/index.js";
import { ActionEnvironment, ToolInstaller, VerifyInconclusive } from "../src/index.js";

const ROOT = "/cache";
const TOOL = "silk-build-cov";
const ENTRY = `${ROOT}/${TOOL}/2.1.0/x64`;
const RECORD = `${ENTRY}/.effected-integrity.json`;

/** An HTTP client that answers every request with `body`, counting them. */
const serving = (body = "") => {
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

/** The live installer over a memory volume, and the volume's own `FileSystem` for a build to write with. */
const live = (handle: MemoryFileSystemHandle, http = serving().layer) =>
	Layer.merge(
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
		),
		handle.layer,
	);

/** The caller's check failed: the tree is bad. */
class CheckFailed extends Data.TaggedError("CheckFailed")<{ readonly code: number }> {}
/** The caller's check could not start: nothing is known about the tree. */
class CheckNotRun extends Data.TaggedError("CheckNotRun")<{ readonly why: string }> {}
class BuildBroke extends Data.TaggedError("BuildBroke")<{ readonly output: string }> {}

/** A build that writes `lib/cov.js` holding `contents`, counting its runs. */
const building =
	(runs: Array<string>, contents = "good") =>
	(prefix: string) =>
		Effect.gen(function* () {
			runs.push(prefix);
			const fs = yield* FileSystem.FileSystem;
			yield* fs.makeDirectory(`${prefix}/lib`, { recursive: true });
			yield* fs.writeFileString(`${prefix}/lib/cov.js`, contents);
		});

/**
 * The caller's check, as the downstream's has it: passes when `lib/cov.js` reads `good`, fails `CheckFailed`
 * otherwise, and could not run at all when `cannotRun` says so. Records every entry it is handed.
 */
const checking = (handle: MemoryFileSystemHandle, cannotRun: () => boolean = () => false) => {
	const seen: Array<ToolEntry<undefined>> = [];
	const verify = (entry: ToolEntry<undefined>) =>
		Effect.gen(function* () {
			seen.push(entry);
			if (cannotRun()) {
				return yield* new VerifyInconclusive({ cause: new CheckNotRun({ why: "no bash" }) });
			}
			if (handle.volume.text(`${entry.directory}/lib/cov.js`) !== "good") {
				return yield* new CheckFailed({ code: 1 });
			}
		});
	return { seen, verify };
};

/** Everything under the cache root but the entry's own tree: a `.staging-*` leftover shows here. */
const outsideEntry = (handle: MemoryFileSystemHandle) =>
	handle.volume.paths().filter((path) => !path.startsWith(`${ENTRY}/`) && path !== ENTRY);

describe("ToolInstaller.provisionBuild naming neither a binary nor requires (live)", () => {
	it.effect("builds, writes the record, answers no binary and the entry as binDir, and a record alone is a hit", () => {
		const handle = MemoryFileSystem.makeSync({});
		const runs: Array<string> = [];
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const call = { tool: TOOL, version: "2.1.0", build: building(runs) };
			const built = yield* installer.provisionBuild(call);
			assert.deepStrictEqual(built, {
				directory: ENTRY,
				binDir: ENTRY,
				binary: undefined,
				hit: false,
				verified: false,
				replaced: false,
			});
			assert.deepStrictEqual(JSON.parse(handle.volume.text(RECORD) ?? "null"), {});
			const again = yield* installer.provisionBuild(call);
			assert.isTrue(again.hit);
			assert.strictEqual(again.binary, undefined);
			assert.deepStrictEqual(runs, [ENTRY], "the hit ran no build");
			// The caller's binDir is the answer's, and checked for nothing.
			const withBin = yield* installer.provisionBuild({ ...call, binDir: "lib" });
			assert.isTrue(withBin.hit);
			assert.strictEqual(withBin.binDir, `${ENTRY}/lib`);
			// An empty requires list names nothing too.
			assert.isTrue((yield* installer.provisionBuild({ ...call, requires: [] })).hit);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a tree without a record is no hit: it is built over", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/lib/cov.js`]: "half" });
		const runs: Array<string> = [];
		return Effect.gen(function* () {
			const built = yield* (yield* ToolInstaller).provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				build: building(runs),
			});
			assert.isFalse(built.hit);
			assert.deepStrictEqual(runs, [ENTRY]);
			assert.strictEqual(handle.volume.text(`${ENTRY}/lib/cov.js`), "good");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a build that restores a record of its own (a hosted-cache restore) is completed with the kit's", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			yield* installer.provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				build: (prefix) =>
					Effect.gen(function* () {
						const fs = yield* FileSystem.FileSystem;
						yield* building([])(prefix);
						// What a restore of an earlier entry brings back: the record, read-only and saying something else.
						yield* fs.writeFileString(`${prefix}/.effected-integrity.json`, '{"package":"sha256.restored"}');
						yield* fs.chmod(`${prefix}/.effected-integrity.json`, 0o444);
					}),
			});
			assert.deepStrictEqual(JSON.parse(handle.volume.text(RECORD) ?? "null"), {}, "the kit's own record replaced it");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.stat(RECORD)).mode & 0o777, 0o644);
			// Even a directory where the record goes is replaced, not written into.
			yield* installer.provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				reinstall: true,
				build: (prefix) =>
					Effect.andThen(
						building([])(prefix),
						fs.makeDirectory(`${prefix}/.effected-integrity.json/x`, { recursive: true }),
					),
			});
			assert.deepStrictEqual(JSON.parse(handle.volume.text(RECORD) ?? "null"), {});
		}).pipe(Effect.provide(live(handle)));
	});
});

describe("ToolInstaller.provisionBuild verify (live)", () => {
	const seeded = (contents: string) => ({ [`${ENTRY}/lib/cov.js`]: contents, [RECORD]: "{}" });

	it.effect("a hit that passes is answered as it is: no build, not replaced", () => {
		const handle = MemoryFileSystem.makeSync(seeded("good"));
		const runs: Array<string> = [];
		const check = checking(handle);
		return Effect.gen(function* () {
			const answer = yield* (yield* ToolInstaller).provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				build: building(runs),
				verify: check.verify,
			});
			assert.isTrue(answer.hit);
			assert.isFalse(answer.replaced);
			assert.deepStrictEqual(check.seen, [
				{ directory: ENTRY, binDir: ENTRY, binary: undefined, hit: true, verified: false },
			]);
			assert.deepStrictEqual(runs, []);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a hit that fails is evicted and built once more, checked again, and answered replaced", () => {
		const handle = MemoryFileSystem.makeSync({ ...seeded("bad"), [`${ENTRY}/stale.o`]: "old" });
		const runs: Array<string> = [];
		const check = checking(handle);
		return Effect.gen(function* () {
			const answer = yield* (yield* ToolInstaller).provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				build: building(runs),
				verify: check.verify,
			});
			assert.isTrue(answer.replaced);
			assert.isFalse(answer.hit);
			assert.deepStrictEqual(
				check.seen.map((entry) => entry.hit),
				[true, false],
			);
			assert.deepStrictEqual(runs, [ENTRY], "built once");
			assert.isFalse(handle.volume.has(`${ENTRY}/stale.o`), "the evicted tree is gone, not merged");
			assert.deepStrictEqual(
				outsideEntry(handle).filter((path) => path.includes(".staging-")),
				[],
			);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a hit that fails, then a rebuild that fails, removes the entry and fails with the build's error", () => {
		const handle = MemoryFileSystem.makeSync(seeded("bad"));
		const check = checking(handle);
		const broke = new BuildBroke({ output: "cc: error" });
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				(yield* ToolInstaller).provisionBuild({
					tool: TOOL,
					version: "2.1.0",
					build: (prefix) =>
						Effect.andThen(
							Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${prefix}/partial.o`, "x")),
							Effect.fail(broke),
						),
					verify: check.verify,
				}),
			);
			assert.strictEqual(error, broke);
			assert.isFalse(handle.volume.has(ENTRY), "the entry verify refused was not put back");
			assert.deepStrictEqual(
				(handle.volume.readDirectory(`${ROOT}`) ?? []).filter((name) => name.startsWith(".staging-")),
				[],
				"nor left beside the entries",
			);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("without verify, reinstall: true still puts the old entry back after a failed rebuild", () => {
		const handle = MemoryFileSystem.makeSync(seeded("bad"));
		return Effect.gen(function* () {
			yield* Effect.flip(
				(yield* ToolInstaller).provisionBuild({
					tool: TOOL,
					version: "2.1.0",
					reinstall: true,
					build: () => Effect.fail(new BuildBroke({ output: "" })),
				}),
			);
			assert.strictEqual(handle.volume.text(`${ENTRY}/lib/cov.js`), "bad");
			assert.strictEqual(handle.volume.text(RECORD), "{}");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a hit whose check could not run fails with VerifyInconclusive, unchanged, and is kept", () => {
		const handle = MemoryFileSystem.makeSync(seeded("bad"));
		const runs: Array<string> = [];
		const check = checking(handle, () => true);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				(yield* ToolInstaller).provisionBuild({
					tool: TOOL,
					version: "2.1.0",
					build: building(runs),
					verify: check.verify,
				}),
			);
			assert.strictEqual(error._tag, "VerifyInconclusive");
			if (error._tag === "VerifyInconclusive") {
				assert.instanceOf(error.cause, CheckNotRun, "the caller's own error rides inside, typed");
				assert.notInclude(error.message, "no bash", "the message never reads the cause");
			}
			assert.deepStrictEqual(runs, [], "nothing was built");
			assert.strictEqual(check.seen.length, 1);
			assert.strictEqual(handle.volume.text(`${ENTRY}/lib/cov.js`), "bad", "the entry was kept");
			assert.strictEqual(handle.volume.text(RECORD), "{}");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a fresh build whose check could not run fails with VerifyInconclusive and keeps the built entry", () => {
		const handle = MemoryFileSystem.makeSync({});
		const runs: Array<string> = [];
		const check = checking(handle, () => true);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				(yield* ToolInstaller).provisionBuild({
					tool: TOOL,
					version: "2.1.0",
					build: building(runs),
					verify: check.verify,
				}),
			);
			assert.instanceOf(error, VerifyInconclusive);
			assert.deepStrictEqual(runs, [ENTRY]);
			assert.strictEqual(handle.volume.text(`${ENTRY}/lib/cov.js`), "good");
			assert.strictEqual(handle.volume.text(RECORD), "{}", "complete, so the next call checks it again");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect(
		"a fresh build that fails its check fails with the caller's error and is evicted, with no second build",
		() => {
			const handle = MemoryFileSystem.makeSync({});
			const runs: Array<string> = [];
			const check = checking(handle);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(
					(yield* ToolInstaller).provisionBuild({
						tool: TOOL,
						version: "2.1.0",
						build: building(runs, "bad"),
						verify: check.verify,
					}),
				);
				assert.instanceOf(error, CheckFailed);
				assert.deepStrictEqual(runs, [ENTRY]);
				assert.isFalse(handle.volume.has(ENTRY));
			}).pipe(Effect.provide(live(handle)));
		},
	);
});

describe("ToolInstaller.provisionBuild verify (cache model)", () => {
	const layer = () =>
		ToolInstaller.layerTest(
			{},
			{ root: ROOT, arch: "x64", cached: [{ tool: TOOL, version: "2.1.0", files: ["lib/cov.js"], built: true }] },
		);

	it.effect("a hit that fails is evicted and built again; one that could not be checked is kept", () => {
		const runs: Array<string> = [];
		let inconclusive = true;
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const call = (verify: (entry: ToolEntry<undefined>) => Effect.Effect<void, CheckFailed | VerifyInconclusive>) =>
				installer.provisionBuild({ tool: TOOL, version: "2.1.0", build: building(runs), verify });
			const kept = yield* Effect.flip(
				call((entry) =>
					inconclusive && entry.hit
						? Effect.fail(new VerifyInconclusive({ cause: "no bash" }))
						: Effect.fail(new CheckFailed({ code: 1 })),
				),
			);
			assert.instanceOf(kept, VerifyInconclusive);
			assert.deepStrictEqual(runs, []);
			inconclusive = false;
			const replaced = yield* call((entry) => (entry.hit ? Effect.fail(new CheckFailed({ code: 1 })) : Effect.void));
			assert.isTrue(replaced.replaced);
			assert.deepStrictEqual(runs, [ENTRY]);
		}).pipe(Effect.provide(layer()), Effect.provide(MemoryFileSystem.makeSync({}).layer));
	});
});

describe("VerifyInconclusive across provisionFile and provisionArchive (live)", () => {
	const BIOME = `${ROOT}/biome/2.0.0/x64`;

	it.effect("provisionFile: a hit is kept and nothing is downloaded; a fresh install is kept", () => {
		const handle = MemoryFileSystem.makeSync({ [`${BIOME}/biome`]: "v2" });
		const http = serving("fresh");
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const call = {
				tool: "biome",
				version: "2.0.0",
				url: "https://h.test/biome",
				binary: "biome",
				verify: () => Effect.fail(new VerifyInconclusive({ cause: "no probe" })),
			};
			const onHit = yield* Effect.flip(installer.provisionFile(call));
			assert.instanceOf(onHit, VerifyInconclusive);
			assert.strictEqual(http.requests(), 0);
			assert.strictEqual(handle.volume.text(`${BIOME}/biome`), "v2");
			const onFresh = yield* Effect.flip(installer.provisionFile({ ...call, reinstall: true }));
			assert.instanceOf(onFresh, VerifyInconclusive);
			assert.strictEqual(http.requests(), 1);
			assert.strictEqual(handle.volume.text(`${BIOME}/biome`), "fresh", "the fresh install was kept");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("provisionArchive: a hit whose check could not run is kept and nothing is downloaded", () => {
		const NODE = `${ROOT}/node/22.11.0/x64`;
		const handle = MemoryFileSystem.makeSync({ [`${NODE}/bin/node`]: "node" });
		const http = serving();
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				(yield* ToolInstaller).provisionArchive({
					tool: "node",
					version: "22.11.0",
					url: "https://h.test/node.tgz",
					format: "tar",
					subdirectory: "node-v22/bin",
					binary: "node",
					verify: () => Effect.fail(new VerifyInconclusive({ cause: "no probe" })),
				}),
			);
			assert.instanceOf(error, VerifyInconclusive);
			assert.strictEqual(http.requests(), 0);
			assert.strictEqual(handle.volume.text(`${NODE}/bin/node`), "node");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});
});

describe("ToolInstaller.provisionBuild: a symbolic link at the entry path (live)", () => {
	const TARGET = "/elsewhere/tree";
	/** A volume whose entry path is a link to a complete-looking tree elsewhere: a record and the file a check reads. */
	const linkedEntry = () => {
		const handle = MemoryFileSystem.makeSync({
			[`${TARGET}/lib/cov.js`]: "good",
			[`${TARGET}/bin/cov`]: "#!/bin/sh",
			[`${TARGET}/.effected-integrity.json`]: "{}",
		});
		const link = Effect.flatMap(FileSystem.FileSystem, (fs) =>
			Effect.andThen(fs.makeDirectory(`${ROOT}/${TOOL}/2.1.0`, { recursive: true }), fs.symlink(TARGET, ENTRY)),
		);
		return { handle, link };
	};

	it.effect("is never a hit: evicted as a link, built as on a miss, verify never sees the target", () => {
		const { handle, link } = linkedEntry();
		const runs: Array<string> = [];
		const check = checking(handle);
		return Effect.gen(function* () {
			yield* link;
			const answer = yield* (yield* ToolInstaller).provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				build: building(runs),
				verify: check.verify,
			});
			assert.isFalse(answer.hit, "a link holding a record is no hit");
			assert.deepStrictEqual(runs, [ENTRY]);
			assert.deepStrictEqual(
				check.seen.map((entry) => entry.hit),
				[false],
				"verify ran once, on the fresh build, never on the link's target",
			);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.lstat(ENTRY)).type, "Directory", "the entry is a real tree now");
			assert.deepStrictEqual(
				[...(handle.volume.readDirectory(TARGET) ?? [])].sort(),
				[".effected-integrity.json", "bin", "lib"],
				"the link's target is untouched",
			);
			assert.strictEqual(handle.volume.text(`${TARGET}/lib/cov.js`), "good");
			assert.strictEqual(handle.volume.text(`${TARGET}/.effected-integrity.json`), "{}");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a call naming a binary the link's target holds is no hit either", () => {
		const { handle, link } = linkedEntry();
		const runs: Array<string> = [];
		return Effect.gen(function* () {
			yield* link;
			const answer = yield* (yield* ToolInstaller).provisionBuild({
				tool: TOOL,
				version: "2.1.0",
				binDir: "bin",
				binary: "cov",
				build: (prefix) =>
					Effect.andThen(
						building(runs)(prefix),
						Effect.flatMap(FileSystem.FileSystem, (fs) =>
							Effect.andThen(
								fs.makeDirectory(`${prefix}/bin`, { recursive: true }),
								fs.writeFileString(`${prefix}/bin/cov`, "built"),
							),
						),
					),
			});
			assert.isFalse(answer.hit);
			assert.deepStrictEqual(runs, [ENTRY]);
			assert.strictEqual(handle.volume.text(`${TARGET}/bin/cov`), "#!/bin/sh", "the target's binary is untouched");
		}).pipe(Effect.provide(live(handle)));
	});
});

describe("ToolInstaller.layerTestOnDisk runs provisionBuild's build and verify", () => {
	it.effect(
		"builds at the entry path on disk, writes the record, verifies, hits after, and replaces a failed hit",
		() => {
			const handle = MemoryFileSystem.makeSync({});
			const runs: Array<string> = [];
			const check = checking(handle);
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const call = { tool: TOOL, version: "2.1.0", build: building(runs), verify: check.verify };
				const built = yield* installer.provisionBuild(call);
				assert.deepStrictEqual(built, {
					directory: ENTRY,
					binDir: ENTRY,
					binary: undefined,
					hit: false,
					verified: false,
					replaced: false,
				});
				assert.deepStrictEqual(runs, [ENTRY], "the build ran at the entry's path under root");
				assert.strictEqual(handle.volume.text(`${ENTRY}/lib/cov.js`), "good", "what the build wrote stays");
				assert.strictEqual(handle.volume.text(RECORD), "{}");
				assert.isTrue((yield* installer.provisionBuild(call)).hit);
				assert.deepStrictEqual(
					check.seen.map((entry) => entry.hit),
					[false, true],
					"verify ran on the fresh build and on the hit",
				);
				// The tree goes bad on disk: verify fails the hit, and the double evicts it and builds again.
				yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${ENTRY}/lib/cov.js`, "bad"));
				const replaced = yield* installer.provisionBuild(call);
				assert.isTrue(replaced.replaced);
				assert.strictEqual(runs.length, 2);
				assert.strictEqual(handle.volume.text(`${ENTRY}/lib/cov.js`), "good");
				// As in the live layer, a hit that failed verify is not put back when the rebuild fails.
				yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${ENTRY}/lib/cov.js`, "bad"));
				const broke = new BuildBroke({ output: "" });
				assert.strictEqual(
					yield* Effect.flip(installer.provisionBuild({ ...call, build: () => Effect.fail(broke) })),
					broke,
				);
				assert.isTrue((yield* installer.find(TOOL, "2.1.0"))._tag === "None", "evicted from the model");
				assert.isFalse(handle.volume.has(ENTRY), "and from the disk");
			}).pipe(
				Effect.provide(
					Layer.merge(ToolInstaller.layerTestOnDisk({}, { root: ROOT, arch: "x64" }), handle.layer).pipe(
						Layer.provide(handle.layer),
					),
				),
			);
		},
	);
});
