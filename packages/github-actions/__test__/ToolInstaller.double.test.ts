// `ToolInstaller.layerTestOnDisk`: `makeTest`'s cache model with the seeded entries written under a root, so a test
// that runs what it was handed needs no staging of its own. The answers are pinned against `makeTest`'s, and the
// files against the volume they landed in.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Exit, FileSystem, Layer, Option, PlatformError } from "effect";
import { ToolInstaller } from "../src/index.js";

const NODE = {
	tool: "node",
	version: "22.11.0",
	url: "https://example.test/node.tar.gz",
	format: "tar",
	subdirectory: "node-v22.11.0-linux-x64/bin",
	binary: "node",
} as const;

describe("ToolInstaller.layerTestOnDisk", () => {
	it.effect("writes each seeded file with its contents, mode 0o755, and a hit's binDir holds the binary", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			// Building the layer is what wrote the files: they are there before any call.
			assert.strictEqual(handle.volume.text("/cache/node/22.11.0/x64/bin/node"), "#!/bin/sh\necho v22.11.0\n");
			const installer = yield* ToolInstaller;
			const provisioned = yield* installer.provisionArchive(NODE);
			assert.deepStrictEqual(provisioned, {
				directory: "/cache/node/22.11.0/x64",
				binDir: "/cache/node/22.11.0/x64/bin",
				binary: "/cache/node/22.11.0/x64/bin/node",
				hit: true,
				verified: false,
				replaced: false,
			});
			const fs = yield* FileSystem.FileSystem;
			const stat = yield* fs.stat(`${provisioned.binDir}/node`);
			assert.strictEqual(stat.mode & 0o777, 0o755);
			assert.deepStrictEqual(yield* installer.find("node", "22.11.0"), Option.some("/cache/node/22.11.0/x64"));
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [{ tool: "node", version: "22.11.0", files: { "bin/node": "#!/bin/sh\necho v22.11.0\n" } }],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("a plain list of paths is written as empty files, and answers as makeTest does", () => {
		const handle = MemoryFileSystem.makeSync({});
		const cached = [{ tool: "biome", version: "2.0.0", files: ["biome"] }];
		return Effect.gen(function* () {
			assert.strictEqual(handle.volume.text("/cache/biome/2.0.0/x64/biome"), "");
			const request = { tool: "biome", version: "2.0.0", url: "https://h.test/biome", binary: "biome" };
			const onDisk = yield* (yield* ToolInstaller).provisionFile(request);
			const inMemory = yield* ToolInstaller.makeTest({}, { root: "/cache", arch: "x64", cached }).provisionFile(
				request,
			);
			assert.deepStrictEqual(onDisk, inMemory);
		}).pipe(
			Effect.provide(ToolInstaller.layerTestOnDisk({}, { root: "/cache", arch: "x64", cached })),
			Effect.provide(handle.layer),
		);
	});

	it.effect("an entry's own directory is where its files go, and what every member answers", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			assert.strictEqual(handle.volume.text("/staged/bats/bin/bats"), "bats");
			assert.isFalse(handle.volume.has("/cache/bats"), "nothing is written at the implied path");
			const provisioned = yield* (yield* ToolInstaller).provisionArchive({
				tool: "bats",
				version: "1.14.0",
				url: "https://h.test/bats.tgz",
				format: "tar",
				subdirectory: "bats-core-1.14.0/bin",
				binary: "bats",
			});
			assert.deepStrictEqual(provisioned, {
				directory: "/staged/bats",
				binDir: "/staged/bats/bin",
				binary: "/staged/bats/bin/bats",
				hit: true,
				verified: false,
				replaced: false,
			});
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [{ tool: "bats", version: "1.14.0", files: { "bin/bats": "bats" }, directory: "/staged/bats" }],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("remove evicts the entry and deletes its directory, as live; a second remove answers false", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			assert.isTrue(yield* installer.remove("node", "22.11.0"));
			assert.isFalse(handle.volume.has("/staged/node"), "the entry's own directory is deleted");
			assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")));
			assert.isFalse(yield* installer.remove("node", "22.11.0"));
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"], directory: "/staged/node" }],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("an explicit remove override wins, and the directory stays", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			assert.isFalse(yield* (yield* ToolInstaller).remove("node", "22.11.0"));
			assert.isTrue(handle.volume.has("/cache/node/22.11.0/x64/bin/node"));
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(
					{ remove: () => Effect.succeed(false) },
					{ root: "/cache", arch: "x64", cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"] }] },
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect(
		"the model is on with no entries, and an undeclared install leaves an empty file at each checked path",
		() => {
			const handle = MemoryFileSystem.makeSync({});
			const downloads: Array<string> = [];
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")), "find answers rather than dying");
				const provisioned = yield* installer.provisionArchive(NODE);
				assert.deepStrictEqual(downloads, [NODE.url]);
				assert.isFalse(provisioned.hit);
				assert.strictEqual(handle.volume.text(provisioned.binary), "", "the binary the call checks, empty");
				// The installed entry joins the model: the next call is a hit with no download.
				assert.isTrue((yield* installer.provisionArchive(NODE)).hit);
				assert.deepStrictEqual(downloads, [NODE.url]);
			}).pipe(
				Effect.provide(
					ToolInstaller.layerTestOnDisk(
						{ download: (url) => Effect.sync(() => void downloads.push(url)).pipe(Effect.as("/downloaded")) },
						{ root: "/cache", arch: "x64" },
					),
				),
				Effect.provide(handle.layer),
			);
		},
	);

	it.effect("a file that cannot be written fails the layer with the file system's error", () => {
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "writeFile",
			pathOrDescriptor: "/cache",
		});
		const handle = MemoryFileSystem.makeSync({}, { faults: { writeFile: () => Effect.fail(denied) } });
		return Effect.gen(function* () {
			const exit = yield* Effect.exit(
				Layer.build(
					ToolInstaller.layerTestOnDisk(
						{},
						{ root: "/cache", arch: "x64", cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"] }] },
					),
				).pipe(Effect.scoped),
			);
			assert.deepStrictEqual(exit, Exit.fail(denied));
		}).pipe(Effect.provide(handle.layer));
	});

	it.live("on the real disk, a seeded binary runs as written", () => {
		const root = mkdtempSync(join(tmpdir(), "tool-double-"));
		return Effect.gen(function* () {
			const provisioned = yield* (yield* ToolInstaller).provisionArchive(NODE);
			const output = execFileSync(join(provisioned.binDir, "node"), { encoding: "utf8" });
			assert.strictEqual(output, "v22.11.0\n");
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(
					{},
					{
						root,
						arch: "x64",
						cached: [{ tool: "node", version: "22.11.0", files: { "bin/node": "#!/bin/sh\necho v22.11.0\n" } }],
					},
				),
			),
			Effect.provide(NodeServices.layer),
			Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
		);
	});
});

describe("ToolInstaller doubles: requires, verify, installs and place", () => {
	const LIBRARY = {
		tool: "bats-support",
		version: "0.3.0",
		url: "https://example.test/bats-support.tgz",
		format: "tar",
		subdirectory: "bats-support-0.3.0",
		requires: ["load.bash"],
	} as const;
	const downloadsInto = (calls: Array<string>) => ({
		download: (url: string) => Effect.sync(() => void calls.push(url)).pipe(Effect.as("/downloaded")),
	});

	it.effect("makeTest: a hit must hold every required file, and none is a binary", () => {
		const calls: Array<string> = [];
		const installer = ToolInstaller.makeTest(downloadsInto(calls), {
			root: "/cache",
			arch: "x64",
			cached: [
				{ tool: "bats-support", version: "0.3.0", files: ["load.bash"] },
				{ tool: "bats-assert", version: "2.1.0", files: ["src/assert.bash"] },
			],
		});
		return Effect.gen(function* () {
			const held = yield* installer.provisionArchive(LIBRARY);
			assert.deepStrictEqual(held, {
				directory: "/cache/bats-support/0.3.0/x64",
				binDir: "/cache/bats-support/0.3.0/x64",
				binary: undefined,
				hit: true,
				verified: false,
				replaced: false,
			});
			assert.deepStrictEqual(calls, []);
			const missing = yield* installer.provisionArchive({
				...LIBRARY,
				tool: "bats-assert",
				version: "2.1.0",
				url: "https://example.test/bats-assert.tgz",
			});
			assert.isFalse(missing.hit, "an entry without load.bash is reinstalled over");
			assert.deepStrictEqual(calls, ["https://example.test/bats-assert.tgz"]);
		});
	});

	it.effect("makeTest: a declared install that lacks a checked file fails layoutUnexpected and caches nothing", () => {
		const installer = ToolInstaller.makeTest(downloadsInto([]), {
			root: "/cache",
			arch: "x64",
			cached: [],
			installs: [{ tool: "bats-support", version: "0.3.0", files: ["README.md"] }],
		});
		return Effect.gen(function* () {
			const error = yield* Effect.flip(installer.provisionArchive(LIBRARY));
			assert.strictEqual(error.reason, "layoutUnexpected");
			assert.strictEqual(error.required, "load.bash");
			assert.strictEqual(error.subject, LIBRARY.url);
			assert.isTrue(Option.isNone(yield* installer.find("bats-support", "0.3.0")));
		});
	});

	it.effect("makeTest: a hit failing verify is evicted through remove and installed again, answered replaced", () => {
		const calls: Array<string> = [];
		const removed: Array<string> = [];
		// An observing `remove`: an override wins over the model, and the eviction goes through the member.
		const installer = ToolInstaller.makeTest(
			{
				...downloadsInto(calls),
				remove: (tool, version) => Effect.sync(() => removed.push(`${tool}@${version}`)).pipe(Effect.as(true)),
			},
			{
				root: "/cache",
				arch: "x64",
				cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"] }],
				installs: [{ tool: "node", version: "22.11.0", files: { "bin/node": "fresh" } }],
			},
		);
		const hits: Array<boolean> = [];
		return Effect.gen(function* () {
			const provisioned = yield* installer.provisionArchive({
				...NODE,
				verify: (entry) => {
					hits.push(entry.hit);
					return entry.hit ? Effect.fail("stale" as const) : Effect.void;
				},
			});
			assert.isTrue(provisioned.replaced);
			assert.deepStrictEqual(hits, [true, false]);
			assert.deepStrictEqual(removed, ["node@22.11.0"]);
			assert.deepStrictEqual(calls, [NODE.url]);
		});
	});

	it.effect(
		"makeTest: a fresh install failing verify fails with the caller's error and leaves the model without it",
		() => {
			const installer = ToolInstaller.makeTest(downloadsInto([]), { root: "/cache", arch: "x64", cached: [] });
			return Effect.gen(function* () {
				const error = yield* Effect.flip(
					installer.provisionArchive({ ...NODE, verify: () => Effect.fail("bad" as const) }),
				);
				assert.strictEqual(error, "bad");
				assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")), "evicted, as the live layer does");
			});
		},
	);

	it.effect(
		"makeTest: place succeeds for an entry the model holds, fails placeFailed otherwise, and dies with no model",
		() =>
			Effect.gen(function* () {
				const installer = ToolInstaller.makeTest(
					{},
					{ root: "/cache", arch: "x64", cached: [{ tool: "bats-mock", version: "1.2.5", files: ["stub.bash"] }] },
				);
				yield* installer.place("/cache/bats-mock/1.2.5/x64", "/home/u/.local/share/bats-mock");
				const error = yield* Effect.flip(installer.place("/cache/other/1/x64", "/home/u/.local/share/other"));
				assert.strictEqual(error.reason, "placeFailed");
				assert.strictEqual(error.subject, "/home/u/.local/share/other");
				const exit = yield* Effect.exit(ToolInstaller.makeTest().place("/a", "/b"));
				assert.isTrue(Exit.hasDies(exit));
			}),
	);

	it.effect(
		"layerTestOnDisk: an install writes what installs declares, replacing the entry, and place copies it",
		() => {
			const handle = MemoryFileSystem.makeSync({});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const provisioned = yield* installer.provisionArchive(LIBRARY);
				assert.isFalse(provisioned.hit, "the seeded entry lacked load.bash");
				assert.strictEqual(handle.volume.text(`${provisioned.directory}/load.bash`), "loaded");
				assert.isFalse(handle.volume.has(`${provisioned.directory}/stale.txt`), "replaced, not merged");
				yield* installer.place(provisioned.directory, "/home/u/.local/share/bats-support");
				assert.strictEqual(handle.volume.text("/home/u/.local/share/bats-support/load.bash"), "loaded");
			}).pipe(
				Effect.provide(
					ToolInstaller.layerTestOnDisk(downloadsInto([]), {
						root: "/cache",
						arch: "x64",
						cached: [{ tool: "bats-support", version: "0.3.0", files: { "stale.txt": "old" } }],
						installs: [{ tool: "bats-support", version: "0.3.0", files: { "load.bash": "loaded" } }],
					}),
				),
				Effect.provide(handle.layer),
			);
		},
	);

	it.live("layerTestOnDisk: cached without its binary, installed again, then run", () => {
		const root = mkdtempSync(join(tmpdir(), "effected-double-install-"));
		return Effect.gen(function* () {
			const provisioned = yield* (yield* ToolInstaller).provisionArchive(NODE);
			assert.isFalse(provisioned.hit);
			assert.strictEqual(execFileSync(provisioned.binary, { encoding: "utf8" }), "v22.11.0\n");
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(downloadsInto([]), {
					root,
					cached: [{ tool: "node", version: "22.11.0", files: ["README.md"] }],
					installs: [{ tool: "node", version: "22.11.0", files: { "bin/node": "#!/bin/sh\necho v22.11.0\n" } }],
				}),
			),
			Effect.provide(NodeServices.layer),
			Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
		);
	});

	it.effect("layerTestOnDisk: a hit failing verify deletes the evicted entry's directory before reinstalling", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const provisioned = yield* (yield* ToolInstaller).provisionArchive({
				...NODE,
				verify: (entry) =>
					handle.volume.text(entry.binary) === "poisoned" ? Effect.fail("bad" as const) : Effect.void,
			});
			assert.isTrue(provisioned.replaced);
			assert.isFalse(handle.volume.has(`${provisioned.directory}/leftover`), "the evicted directory went");
			assert.strictEqual(handle.volume.text(provisioned.binary), "good");
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(downloadsInto([]), {
					root: "/cache",
					arch: "x64",
					cached: [{ tool: "node", version: "22.11.0", files: { "bin/node": "poisoned", leftover: "x" } }],
					installs: [{ tool: "node", version: "22.11.0", files: { "bin/node": "good" } }],
				}),
			),
			Effect.provide(handle.layer),
		);
	});
});
