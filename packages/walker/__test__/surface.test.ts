// Every module's keys, and the strings an error, a log or a stored value may
// hold: the class identifiers, the tags and the messages, pinned whole.

import { assert, describe, it } from "@effect/vitest";
import * as Confine from "../src/Confine.js";
import * as ConfineByRegion from "../src/ConfineByRegion.js";
import * as Descend from "../src/Descend.js";
import * as DescendSync from "../src/DescendSync.js";
import * as Expand from "../src/Expand.js";
import * as Index from "../src/index.js";
import * as NodeSyncPort from "../src/node/NodeSyncPort.js";
import * as Node from "../src/node.js";
import * as PosixPath from "../src/PosixPath.js";
import * as SyncPort from "../src/SyncPort.js";
import * as Walker from "../src/Walker.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = { Confine, ConfineByRegion, Descend, DescendSync, Expand, PosixPath, SyncPort, Walker };

describe("the module surfaces", () => {
	it("Walker exports the upward walks as functions, with one primitive for a search over directories", () => {
		assert.deepStrictEqual(keys(Walker), [
			"ascend",
			"ascendSync",
			"ascendToMarker",
			"ascendToMarkerSync",
			"ascendWithin",
			"ascendWithinSync",
			"findUpward",
			"findUpwardAll",
			"findUpwardAllSync",
			"findUpwardSync",
			"findUpwardSyncWith",
			"findUpwardWith",
			"firstMatch",
		]);
	});

	it("the downward walk is Descend, DescendSync and Expand", () => {
		assert.deepStrictEqual(keys(Descend), ["DescendError", "descend", "descendEntries"]);
		assert.deepStrictEqual(keys(DescendSync), ["descendEntriesSync", "descendSync"]);
		assert.deepStrictEqual(keys(Expand), ["GlobExpansionError", "compileAndExpand"]);
	});

	it("containment is Confine, lexical and physical, and ConfineByRegion", () => {
		assert.deepStrictEqual(keys(Confine), [
			"PathEscapeError",
			"PathEscapeReason",
			"real",
			"realSync",
			"relative",
			"relativeResult",
			"relativeWithin",
			"relativeWithinSync",
		]);
		assert.deepStrictEqual(keys(ConfineByRegion), [
			"RegionEscapeError",
			"RegionEscapeReason",
			"confineByRegion",
			"confineByRegionSync",
		]);
	});

	it("PosixPath exports functions and the separator; SyncPort holds types alone", () => {
		assert.deepStrictEqual(keys(PosixPath), [
			"basename",
			"dirname",
			"extname",
			"fromPlatform",
			"isAbsolute",
			"join",
			"normalize",
			"relative",
			"sep",
		]);
		assert.deepStrictEqual(keys(SyncPort), []);
	});

	it("the index lists the eight modules, and the node entry its one", () => {
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, object>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
		assert.deepStrictEqual(keys(Node), ["NodeSyncPort"]);
		assert.strictEqual(Node.NodeSyncPort, NodeSyncPort);
		assert.deepStrictEqual(keys(NodeSyncPort), ["fileSystem", "ops", "path"]);
		assert.deepStrictEqual(NodeSyncPort.ops, { fileSystem: NodeSyncPort.fileSystem, path: NodeSyncPort.path });
	});
});

describe("the strings that outlive a build", () => {
	it("the errors keep every identifier, tag and message", () => {
		const descend = new Descend.DescendError({ pattern: "src/*", reason: "unreadableDirectory", path: "src" });
		const escaped = new Confine.PathEscapeError({ candidate: "../x", reason: "traversal" });
		const region = new ConfineByRegion.RegionEscapeError({
			target: "/p/l",
			link: "/p/l",
			reason: "leaves",
			region: "r",
		});
		const expansion = new Expand.GlobExpansionError({ pattern: "src/*", cause: descend });
		assert.deepStrictEqual(
			[
				[Descend.DescendError.identifier, descend._tag, descend.message],
				[Confine.PathEscapeError.identifier, escaped._tag, escaped.message],
				[ConfineByRegion.RegionEscapeError.identifier, region._tag, region.message],
				[Expand.GlobExpansionError.identifier, expansion._tag, expansion.message],
			],
			[
				["DescendError", "DescendError", 'glob descent for "src/*" could not read "src"'],
				["PathEscapeError", "PathEscapeError", 'the path "../x" climbs above the base directory'],
				[
					"RegionEscapeError",
					"RegionEscapeError",
					'the path "/p/l" cannot be followed: the link "/p/l" of region "r" leads out of it',
				],
				[
					"GlobExpansionError",
					"GlobExpansionError",
					'glob expansion of "src/*" failed during descend: glob descent for "src/*" could not read "src"',
				],
			],
		);
	});

	// Each prefix is `Walker.`, the name the message had before its function had a module of its own. A message does
	// not follow a renamed function.
	it("a defect of a confinement check keeps the prefix of its message", () => {
		const { ops } = NodeSyncPort;
		const { readLink: _, ...withoutReadLink } = ops.fileSystem;
		const messageOf = (run: () => unknown): string => {
			try {
				run();
			} catch (error) {
				assert.instanceOf(error, Error);
				return error.message;
			}
			return "no error";
		};
		assert.deepStrictEqual(
			[
				messageOf(() => Confine.realSync("repo", "x", ops)),
				messageOf(() => Confine.relativeWithinSync("repo", "/x", ops)),
				messageOf(() => ConfineByRegion.confineByRegionSync("x", { regions: [] }, ops)),
				messageOf(() =>
					ConfineByRegion.confineByRegionSync("/x", { regions: [] }, { ...ops, fileSystem: withoutReadLink }),
				),
				messageOf(() => PosixPath.fromPlatform("x", ":")),
			],
			[
				'Walker.confineRealSync: base must be an absolute path, received "repo"',
				'Walker.relativeWithinSync: base must be an absolute path, received "repo"',
				'Walker.confineByRegionSync: target must be an absolute path, received "x"',
				"Walker.confineByRegionSync: the file system port must supply readLink",
				'PosixPath.fromPlatform: the separator must be "/" or "\\\\", received ":"',
			],
		);
	});

	it("the separator is the POSIX one", () => {
		assert.strictEqual(PosixPath.sep, "/");
	});
});
