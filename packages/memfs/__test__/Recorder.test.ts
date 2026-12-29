// The call recorder (#1471): `MemoryFileSystem.makeRecorder()` is a full spy map
// that appends every member call and its path arguments to one trace, and
// `makeSpied` / `layerSpied` hang spies on ANY FileSystem. The real-disk run
// is integration/recorder.int.test.ts.

import { assert, describe, it } from "@effect/vitest";
import type { Scope } from "effect";
import { Effect, FileSystem, Layer, PathFilter, Stream } from "effect";
import * as MemoryFileSystem from "../src/MemoryFileSystem.js";

const seeded = { "/repo/a.txt": "a", "/repo/secret.txt": "s", "/repo/dir/b.txt": "b" };

describe("MemoryFileSystem.makeRecorder", () => {
	it.effect("records the member, its real arguments and its path", () => {
		const recorder = MemoryFileSystem.makeRecorder();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.stat("/repo/a.txt");
			yield* fs.makeDirectory("/repo/new", { recursive: true });
			const calls = recorder.calls;
			assert.deepStrictEqual(calls, [
				{ method: "stat", args: ["/repo/a.txt"], paths: ["/repo/a.txt"] },
				{ method: "makeDirectory", args: ["/repo/new", { recursive: true }], paths: ["/repo/new"] },
			]);
			const second = calls[1];
			if (second?.method === "makeDirectory") {
				// Narrowing on `method` types `args` as that member's parameters.
				assert.strictEqual(second.args[1]?.recursive, true);
			} else {
				assert.fail("expected makeDirectory");
			}
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
	});

	it.effect("names both paths of a two-path member, glob's root, and a temp directory's parent", () => {
		const recorder = MemoryFileSystem.makeRecorder();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.rename("/repo/a.txt", "/repo/c.txt");
			yield* fs.symlink("c.txt", "/repo/link");
			yield* fs.glob("*.txt", { root: "/repo" });
			// A list records its pattern strings, a built filter none: only the root.
			yield* fs.glob(["**/*.txt", "!secret.txt"], { root: "/repo" });
			yield* fs.glob(PathFilter.make([PathFilter.include("*.txt")]), { root: "/repo" });
			yield* fs.makeTempDirectory({ directory: "/repo" });
			yield* fs.makeTempDirectory();
			const byMethod = (method: string) => recorder.calls.filter((call) => call.method === method);
			assert.deepStrictEqual(byMethod("rename")[0]?.paths, ["/repo/a.txt", "/repo/c.txt"]);
			assert.deepStrictEqual(byMethod("symlink")[0]?.paths, ["c.txt", "/repo/link"]);
			assert.deepStrictEqual(byMethod("glob")[0]?.paths, ["*.txt", "/repo"]);
			assert.deepStrictEqual(byMethod("glob")[1]?.paths, ["**/*.txt", "!secret.txt", "/repo"]);
			assert.deepStrictEqual(byMethod("glob")[2]?.paths, ["/repo"]);
			assert.deepStrictEqual(
				byMethod("makeTempDirectory").map((call) => call.paths),
				[["/repo"], []],
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
	});

	it.effect("a derived member records itself, then the core member it runs through", () => {
		const recorder = MemoryFileSystem.makeRecorder();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.readFileString("/repo/a.txt");
			yield* fs.exists("/repo/nope");
			assert.deepStrictEqual(
				recorder.calls.map((call) => call.method),
				["readFileString", "readFile", "exists", "access"],
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
	});

	it.effect("records a failing call too: a trace shows what was attempted", () => {
		const recorder = MemoryFileSystem.makeRecorder();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* Effect.flip(fs.stat("/repo/missing"));
			assert.strictEqual(error.reason._tag, "NotFound");
			assert.deepStrictEqual(recorder.paths(), ["/repo/missing"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
	});

	it.effect("paths filters by member; calls is a copy; clear forgets", () => {
		const recorder = MemoryFileSystem.makeRecorder();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.stat("/repo/a.txt");
			yield* fs.readDirectory("/repo/dir");
			yield* fs.readFile("/repo/dir/b.txt");
			assert.deepStrictEqual(recorder.paths("readDirectory", "readFile"), ["/repo/dir", "/repo/dir/b.txt"]);
			assert.notInclude(recorder.paths(), "/repo/secret.txt");
			const before = recorder.calls;
			yield* fs.stat("/repo/a.txt");
			assert.strictEqual(before.length, 3, "an earlier copy does not grow");
			recorder.clear();
			assert.deepStrictEqual(recorder.calls, []);
			yield* fs.lstat("/repo/a.txt");
			assert.deepStrictEqual(recorder.paths(), ["/repo/a.txt"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { spies: recorder.spies })));
	});
});

describe("MemoryFileSystem.makeSpied / layerSpied", () => {
	it.effect("makeSpied observes any FileSystem and still performs the call", () =>
		Effect.gen(function* () {
			const recorder = MemoryFileSystem.makeRecorder();
			const base = yield* MemoryFileSystem.makeWith(seeded);
			const fs = MemoryFileSystem.makeSpied(base, recorder.spies);
			yield* fs.writeFileString("/repo/w.txt", "w");
			assert.strictEqual(yield* base.readFileString("/repo/w.txt"), "w", "the write reached the base");
			assert.deepStrictEqual(recorder.paths("writeFile"), ["/repo/w.txt"]);
		}),
	);

	it.effect("every function-valued member is intercepted and has a recorder spy", () =>
		Effect.gen(function* () {
			const recorder = MemoryFileSystem.makeRecorder();
			const base = yield* MemoryFileSystem.makeWith(seeded);
			const fs = MemoryFileSystem.makeSpied(base, recorder.spies);
			const members = Object.keys(base).filter(
				(key) => typeof (base as unknown as Record<string, unknown>)[key] === "function",
			);
			assert.isAbove(members.length, 30);
			assert.sameMembers(Object.keys(recorder.spies), members);
			const forwardedUntouched = members.filter(
				(key) => (fs as unknown as Record<string, unknown>)[key] === (base as unknown as Record<string, unknown>)[key],
			);
			assert.deepStrictEqual(forwardedUntouched, []);
		}),
	);

	it("an unknown spy key throws RangeError at the call", () => {
		const base = Effect.runSync(MemoryFileSystem.make);
		assert.throws(
			() => MemoryFileSystem.makeSpied(base, { raed: () => undefined } as never),
			RangeError,
			/unknown fault key\(s\) "raed"/,
		);
	});

	it.effect("layerSpied decorates the FileSystem provided beneath it", () => {
		const recorder = MemoryFileSystem.makeRecorder();
		const Spied = MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(MemoryFileSystem.layerWith(seeded)));
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString("/repo/a.txt"), "a");
			assert.deepStrictEqual(recorder.paths("readFile"), ["/repo/a.txt"]);
		}).pipe(Effect.provide(Spied));
	});
});

// The trace layerSpied leaves for one call of each member, pinned (#1617): a
// derived member records itself and then the core member `FileSystem.make`
// runs it through; a core member records itself alone, because what the
// implementation does beneath it never reaches the wrapper. A read records
// `readFile`, never `open`: only `stream` and `sink` run through `open`.
describe("what layerSpied records for one call", () => {
	const tree = {
		"/r/a.txt": "a",
		"/r/sub/b.txt": "b",
		"/r/link": MemoryFileSystem.symlink("sub"),
	};
	const traceOf = (program: (fs: FileSystem.FileSystem) => Effect.Effect<unknown, unknown, Scope.Scope>) => {
		const recorder = MemoryFileSystem.makeRecorder();
		const Spied = MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(MemoryFileSystem.layerWith(tree)));
		return Effect.gen(function* () {
			yield* program(yield* FileSystem.FileSystem);
			return recorder.calls.map((call) => `${call.method} ${call.paths.join(" ")}`.trimEnd());
		}).pipe(Effect.scoped, Effect.provide(Spied));
	};

	it.effect("the derived members: themselves, then the core member they run through", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* traceOf((fs) => fs.readFileString("/r/a.txt")), [
				"readFileString /r/a.txt",
				"readFile /r/a.txt",
			]);
			assert.deepStrictEqual(yield* traceOf((fs) => fs.exists("/r/a.txt")), ["exists /r/a.txt", "access /r/a.txt"]);
			assert.deepStrictEqual(yield* traceOf((fs) => fs.writeFileString("/r/c.txt", "c")), [
				"writeFileString /r/c.txt",
				"writeFile /r/c.txt",
			]);
			assert.deepStrictEqual(yield* traceOf((fs) => Stream.runDrain(fs.stream("/r/a.txt"))), [
				"stream /r/a.txt",
				"open /r/a.txt",
			]);
			assert.deepStrictEqual(
				yield* traceOf((fs) => Stream.run(Stream.make(new Uint8Array([1])), fs.sink("/r/d.txt"))),
				["sink /r/d.txt", "open /r/d.txt"],
			);
		}),
	);

	it.effect("glob: itself, a readDirectoryEntries per directory it lists, a stat per link it meets", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* traceOf((fs) => fs.glob("**/*.txt", { root: "/r" })), [
				"glob **/*.txt /r",
				"readDirectoryEntries /r",
				"stat /r/link",
				"readDirectoryEntries /r/sub",
			]);
		}),
	);

	it.effect("a core member records itself alone, whatever the volume does beneath it", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* traceOf((fs) => fs.readFile("/r/a.txt")), ["readFile /r/a.txt"]);
			assert.deepStrictEqual(yield* traceOf((fs) => fs.copy("/r/sub", "/r/sub2")), ["copy /r/sub /r/sub2"]);
			assert.deepStrictEqual(yield* traceOf((fs) => fs.realPath("/r/link")), ["realPath /r/link"]);
			// The scoped temp directory's removal at scope close is the volume's own, not a `remove` call.
			assert.deepStrictEqual(yield* traceOf((fs) => fs.makeTempDirectoryScoped()), ["makeTempDirectoryScoped"]);
		}),
	);
});
