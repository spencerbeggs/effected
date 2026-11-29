// Uniform spies (#1481): `MemoryFileSystem.spiesWith(onCall)` builds a spy on
// every FileSystem member from one callback, and `recorder({ onCall })` runs the
// same callback before each call is recorded. Both derive their member list and
// path extraction from the recorder's one table.

import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import type { MemoryFileSystemFaultMethod } from "../src/index.js";
import { MemoryFileSystem } from "../src/index.js";

const seeded = { "/repo/a.txt": "a", "/repo/b.txt": "b" };

interface Seen {
	readonly method: MemoryFileSystemFaultMethod;
	readonly paths: ReadonlyArray<string>;
}

describe("MemoryFileSystem.spiesWith", () => {
	it.effect("has a spy for every function-valued FileSystem member, and each one fires", () =>
		Effect.gen(function* () {
			const base = yield* MemoryFileSystem.makeWith(seeded);
			const members = Object.keys(base).filter(
				(key) => typeof (base as unknown as Record<string, unknown>)[key] === "function",
			);
			assert.isAbove(members.length, 30);
			const fired: Array<string> = [];
			const spies = MemoryFileSystem.spiesWith((method) => {
				fired.push(method);
			});
			assert.sameMembers(Object.keys(spies), members);
			for (const member of members) {
				const spy = (spies as Record<string, ((...args: ReadonlyArray<unknown>) => void) | undefined>)[member];
				assert.isFunction(spy, `no spy for ${member}`);
				spy?.("/repo/a.txt", "/repo/b.txt");
			}
			assert.deepStrictEqual(fired, members);
		}),
	);

	it.effect("passes the same paths the recorder records, and the raw arguments", () => {
		const program = Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.rename("/repo/a.txt", "/repo/c.txt");
			yield* fs.glob("*.txt", { root: "/repo" });
			yield* fs.makeTempDirectory();
			yield* fs.makeDirectory("/repo/d", { recursive: true });
		});
		const seen: Array<Seen & { readonly args: ReadonlyArray<unknown> }> = [];
		const spies = MemoryFileSystem.spiesWith((method, paths, args) => {
			seen.push({ method, paths, args });
		});
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			yield* program.pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies })));
			yield* program.pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
			assert.isAbove(seen.length, 4);
			assert.deepStrictEqual(
				seen.map(({ method, paths }) => ({ method, paths })),
				recorder.calls.map(({ method, paths }) => ({ method, paths })),
			);
			assert.deepStrictEqual(seen.find((call) => call.method === "makeDirectory")?.args, [
				"/repo/d",
				{ recursive: true },
			]);
		});
	});

	it("a callback may take fewer than all three parameters", () => {
		const methods: Array<MemoryFileSystemFaultMethod> = [];
		const spies = MemoryFileSystem.spiesWith((method) => {
			methods.push(method);
		});
		spies.stat?.("/x");
		assert.deepStrictEqual(methods, ["stat"]);
	});

	it.effect("changes the disk at the third realPath call through layerSpied", () => {
		const handle = MemoryFileSystem.makeSync({ ...seeded, "/repo/link": MemoryFileSystem.symlink("a.txt") });
		let realPaths = 0;
		const spies = MemoryFileSystem.spiesWith((method, paths) => {
			if (method === "realPath" && ++realPaths === 3 && paths[0] === "/repo/link") {
				handle.remove("/repo/link");
				handle.symlink("b.txt", "/repo/link");
			}
		});
		const Hooked = MemoryFileSystem.layerSpied(spies).pipe(Layer.provide(handle.layer));
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const resolved = [
				yield* fs.realPath("/repo/link"),
				yield* fs.realPath("/repo/link"),
				yield* fs.realPath("/repo/link"),
				yield* fs.realPath("/repo/link"),
			];
			assert.deepStrictEqual(resolved, ["/repo/a.txt", "/repo/a.txt", "/repo/b.txt", "/repo/b.txt"]);
			assert.strictEqual(realPaths, 4);
		}).pipe(Effect.provide(Hooked));
	});
});

describe("MemoryFileSystem.recorder({ onCall })", () => {
	it.effect("runs onCall before each call is recorded", () => {
		const recordedBefore: Array<number> = [];
		const seen: Array<Seen> = [];
		const recorder = MemoryFileSystem.recorder({
			onCall: (method, paths) => {
				recordedBefore.push(recorder.calls.length);
				seen.push({ method, paths });
			},
		});
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.stat("/repo/a.txt");
			yield* fs.readFileString("/repo/b.txt");
			assert.deepStrictEqual(recordedBefore, [0, 1, 2]);
			assert.deepStrictEqual(
				seen,
				recorder.calls.map(({ method, paths }) => ({ method, paths })),
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
	});
});
