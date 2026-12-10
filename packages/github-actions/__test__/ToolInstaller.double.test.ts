// `ToolInstaller.layerTestOnDisk`: `makeTest`'s cache model with the seeded entries written under a root, so a test
// that runs what it was handed needs no staging of its own. The answers are pinned against `makeTest`'s, and the
// files against the volume they landed in.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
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
			assert.deepStrictEqual(provisioned, { directory: "/staged/bats", binDir: "/staged/bats/bin" });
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

	it.effect("the model is on with no entries, and the install path writes nothing", () => {
		const handle = MemoryFileSystem.makeSync({});
		const downloads: Array<string> = [];
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")), "find answers rather than dying");
			const provisioned = yield* installer.provisionArchive(NODE);
			assert.deepStrictEqual(downloads, [NODE.url]);
			assert.isFalse(handle.volume.has(provisioned.directory), "the double installs nothing");
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTestOnDisk(
					{ download: (url) => Effect.sync(() => void downloads.push(url)).pipe(Effect.as("/downloaded")) },
					{ root: "/cache", arch: "x64" },
				),
			),
			Effect.provide(handle.layer),
		);
	});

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
