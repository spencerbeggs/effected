// The public surface: the runtime keys of each entry and module.

import { assert, describe, it } from "@effect/vitest";
import * as Index from "../src/index.js";
import * as MemoryFileSystem from "../src/MemoryFileSystem.js";
import * as Node from "../src/node.js";

describe("the surface of @effected/memfs", () => {
	it("the index lists its modules", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), ["MemoryFileSystem"]);
		assert.strictEqual(Index.MemoryFileSystem.layer, MemoryFileSystem.layer);
		assert.strictEqual(Index.MemoryFileSystem.Volume, MemoryFileSystem.Volume);
	});

	it("MemoryFileSystem", () => {
		assert.deepStrictEqual(Object.keys(MemoryFileSystem).sort(), [
			"Volume",
			"die",
			"directory",
			"directoryWritePermission",
			"errno",
			"failTimes",
			"file",
			"layer",
			"layerDying",
			"layerFaulty",
			"layerSpied",
			"layerWith",
			"layerWithPath",
			"make",
			"makeFaulty",
			"makeGate",
			"makeHandle",
			"makeInterleave",
			"makeMarker",
			"makeRecorder",
			"makeSpied",
			"makeSync",
			"makeWith",
			"onEveryCall",
			"promisesFileSystem",
			"special",
			"spiesWith",
			"symlink",
			"syncFileSystem",
			"wrapFile",
		]);
	});

	it("./node lists its modules", () => {
		assert.deepStrictEqual(Object.keys(Node).sort(), ["NodeDirectorySeed", "NodeSyncFileSystem"]);
		assert.deepStrictEqual(Object.keys(Node.NodeDirectorySeed).sort(), ["read"]);
		assert.deepStrictEqual(Object.keys(Node.NodeSyncFileSystem).sort(), ["fileSystem", "layer", "layerWithPath"]);
	});
});
