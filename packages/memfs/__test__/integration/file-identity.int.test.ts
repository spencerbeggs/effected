// @module-tag int
// Differential oracle for `dev` and `ino`: the same steps on a real tmpdir and
// in memfs, comparing which paths name the same entry. The numbers themselves
// are the host's own, so only equalities are compared. A removed file's inode
// is left out: a host may reuse it, and memfs never does.
import { lstatSync, statSync } from "node:fs";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import * as MemoryFileSystem from "../../src/MemoryFileSystem.js";

interface Identity {
	readonly dev: number;
	readonly ino: number;
}

interface StatPort {
	readonly stat: (path: string) => Identity;
	readonly lstat: (path: string) => Identity;
}

const same = (a: Identity, b: Identity): boolean => a.dev === b.dev && a.ino === b.ino;

const relations = (port: StatPort) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const dir = yield* fs.makeTempDirectoryScoped({ prefix: "memfs-identity-" });
		const at = (name: string): string => `${dir}/${name}`;
		yield* fs.writeFileString(at("a"), "x");
		yield* fs.writeFileString(at("b"), "x");
		yield* fs.symlink(at("a"), at("soft"));
		yield* fs.link(at("a"), at("hard"));
		const a = port.stat(at("a"));
		const b = port.stat(at("b"));
		const linked = {
			twoFiles: same(a, b),
			hardLink: same(a, port.stat(at("hard"))),
			softStat: same(a, port.stat(at("soft"))),
			softLstat: same(a, port.lstat(at("soft"))),
			fileAndDirectory: same(a, port.stat(dir)),
			oneDevice: a.dev === port.lstat(at("soft")).dev && a.dev === port.stat(dir).dev,
		};
		yield* fs.writeFileString(at("a"), "rewritten");
		const written = same(a, port.stat(at("a")));
		yield* fs.rename(at("a"), at("moved"));
		const renamed = same(a, port.stat(at("moved")));
		yield* fs.rename(at("b"), at("moved"));
		return {
			...linked,
			written,
			renamed,
			replacedKeepsOld: same(a, port.stat(at("moved"))),
			replacedTakesNew: same(b, port.stat(at("moved"))),
		};
	}).pipe(Effect.scoped);

describe("dev and ino against the host", () => {
	it.effect("name the same entries on a real directory and in memory", () =>
		Effect.gen(function* () {
			const host = yield* relations({ stat: statSync, lstat: lstatSync }).pipe(Effect.provide(NodeFileSystem.layer));
			const handle = yield* MemoryFileSystem.makeHandle({});
			const memory = yield* relations(handle.sync).pipe(Effect.provide(handle.layer));
			assert.deepStrictEqual(memory, host);
			assert.deepStrictEqual(host, {
				twoFiles: false,
				hardLink: true,
				softStat: true,
				softLstat: false,
				fileAndDirectory: false,
				oneDevice: true,
				written: true,
				renamed: true,
				replacedKeepsOld: false,
				replacedTakesNew: true,
			});
		}),
	);
});
