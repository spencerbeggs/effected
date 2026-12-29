// `MemoryFileSystem.makeInterleave(run, options)`: a fault value that changes the filesystem right before or right after
// one real call, as another process could between two calls of the code under test.

import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, FileSystem, Layer } from "effect";
import * as MemoryFileSystem from "../src/MemoryFileSystem.js";

const seed = { "/root/a.md": "inside", "/outside/a.md": "OUTSIDE" };

/** The file at `/root/a.md` becomes a link to the one outside. */
const linkOut = (fs: FileSystem.FileSystem) =>
	fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md")));

const kind = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.lstat("/root/a.md")).pipe(
	Effect.map((info) => info.type),
);
const read = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString("/root/a.md"));

describe("MemoryFileSystem.makeInterleave", () => {
	it.effect("by default runs before the first call that names the path, and that call sees the change", () => {
		const swap = MemoryFileSystem.makeInterleave(linkOut, { path: "/root/a.md" });
		return Effect.gen(function* () {
			assert.strictEqual(yield* kind, "File");
			assert.strictEqual(swap.ran, 0);
			assert.strictEqual(yield* read, "OUTSIDE");
			assert.strictEqual(swap.ran, 1);
			assert.strictEqual(yield* kind, "SymbolicLink");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } })));
	});

	it.effect('at: "after" the call answers from before the change, and the next one sees it', () => {
		const swap = MemoryFileSystem.makeInterleave(linkOut, { path: "/root/a.md", at: "after" });
		return Effect.gen(function* () {
			assert.strictEqual(yield* kind, "File");
			assert.strictEqual(swap.ran, 1);
			assert.strictEqual(yield* kind, "SymbolicLink");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { lstat: swap } })));
	});

	it.effect('at: "after" a call that fails, the change still runs and the failure is unchanged', () => {
		const create = MemoryFileSystem.makeInterleave((fs) => fs.writeFileString("/new.txt", "late"), { at: "after" });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* Effect.flip(fs.lstat("/new.txt"))).reason._tag, "NotFound");
			assert.strictEqual(yield* fs.readFileString("/new.txt"), "late");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith({}, { faults: { lstat: create } })));
	});

	it.effect("runs once by default, whatever the call count, and `times` raises that", () => {
		const once = MemoryFileSystem.makeInterleave(() => Effect.void);
		const twice = MemoryFileSystem.makeInterleave(() => Effect.void, { times: 2 });
		return Effect.gen(function* () {
			for (let call = 0; call < 3; call++) {
				yield* read;
				yield* kind;
			}
			assert.strictEqual(once.ran, 1);
			assert.strictEqual(twice.ran, 2);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: once, lstat: twice } })));
	});

	it.effect("leaves a call on another path, or one `when` declines, alone", () => {
		let armed = false;
		const swap = MemoryFileSystem.makeInterleave(linkOut, { path: "/root/a.md", when: () => armed });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			armed = true;
			yield* fs.readFile("/outside/a.md");
			armed = false;
			assert.strictEqual(yield* read, "inside");
			assert.strictEqual(swap.ran, 0);
			armed = true;
			assert.strictEqual(yield* read, "OUTSIDE");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } })));
	});

	it.effect("runs against the unfaulted filesystem, so it never triggers itself or another fault", () => {
		const swap = MemoryFileSystem.makeInterleave((fs) => fs.readFile("/outside/a.md"), { times: 5 });
		return Effect.gen(function* () {
			yield* read;
			assert.strictEqual(swap.ran, 1);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } })));
	});

	it.effect("nth starts at a later matching call, counted afresh for each build", () => {
		const swap = MemoryFileSystem.makeInterleave(
			(fs) => fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md"))),
			{ path: "/root/a.md", nth: 2 },
		);
		const run = Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.readFile("/outside/a.md");
			const before = swap.ran;
			const inside = yield* read;
			assert.strictEqual(swap.ran, before);
			assert.notStrictEqual(yield* read, inside);
			assert.strictEqual(swap.ran, before + 1);
			yield* read;
			assert.strictEqual(swap.ran, before + 1);
		});
		const provided = () => Effect.provide(run, MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } }));
		return Effect.andThen(provided(), () => provided());
	});

	it.effect("a change that fails is a defect: the race was never staged", () => {
		const broken = MemoryFileSystem.makeInterleave((fs) => fs.remove("/missing"));
		return Effect.gen(function* () {
			const exit = yield* Effect.exit(read);
			assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
			assert.strictEqual(broken.ran, 0);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: broken } })));
	});

	it.effect("over the real filesystem, a directory becomes a link between two calls", () =>
		Effect.scoped(
			Effect.gen(function* () {
				const base = yield* Effect.acquireRelease(
					Effect.promise(async () => {
						const dir = await realpath(await mkdtemp(join(tmpdir(), "effected-interleave-")));
						await mkdir(join(dir, "root", "sub"), { recursive: true });
						await mkdir(join(dir, "outside"));
						await writeFile(join(dir, "root", "sub", "a.md"), "inside");
						await writeFile(join(dir, "outside", "a.md"), "OUTSIDE");
						return dir;
					}),
					(dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
				);
				const sub = join(base, "root", "sub");
				const swap = MemoryFileSystem.makeInterleave(
					() =>
						Effect.promise(async () => {
							await rm(sub, { recursive: true });
							await symlink(join(base, "outside"), sub);
						}),
					{ path: join(sub, "a.md") },
				);
				const text = yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(join(sub, "a.md"))).pipe(
					Effect.provide(MemoryFileSystem.layerFaulty({ readFile: swap }).pipe(Layer.provide(NodeFileSystem.layer))),
				);
				assert.strictEqual(text, "OUTSIDE");
				assert.strictEqual(swap.ran, 1);
			}),
		),
	);

	it("refuses invalid options, and a member that answers no Effect", () => {
		assert.throws(
			() => MemoryFileSystem.makeInterleave(() => Effect.void, { times: -1 }),
			RangeError,
			"interleave: times",
		);
		for (const nth of [0, -1, 1.5]) {
			assert.throws(() => MemoryFileSystem.makeInterleave(() => Effect.void, { nth }), RangeError, "interleave: nth");
		}
		const swap = MemoryFileSystem.makeInterleave(() => Effect.void);
		// @ts-expect-error a Stream-returning member takes no interleave
		const faults: MemoryFileSystem.Faults = { watch: swap };
		assert.throws(() => Effect.runSync(MemoryFileSystem.makeWith({}, { faults })), RangeError, '"watch"');
	});
});

describe("MemoryFileSystem.makeMarker", () => {
	const everywhere = (change: MemoryFileSystem.Interleave) =>
		MemoryFileSystem.layerWith(seed, { faults: MemoryFileSystem.onEveryCall(change) });

	it.effect("the change runs once, before the first call after the mark, whatever member that is", () =>
		Effect.gen(function* () {
			// Each program makes different calls after the mark; the change always meets the first of them.
			for (const [first, second] of [
				[kind, read],
				[read, kind],
			] as const) {
				const planned = MemoryFileSystem.makeMarker();
				const swap = MemoryFileSystem.makeInterleave(linkOut, { after: { marker: planned } });
				yield* Effect.gen(function* () {
					assert.strictEqual(yield* kind, "File");
					assert.strictEqual(yield* read, "inside");
					assert.strictEqual(swap.ran, 0);
					planned.mark();
					assert.include(["SymbolicLink", "OUTSIDE"], yield* first);
					assert.strictEqual(swap.ran, 1);
					assert.include(["SymbolicLink", "OUTSIDE"], yield* second);
					assert.strictEqual(swap.ran, 1);
				}).pipe(Effect.provide(everywhere(swap)));
			}
		}),
	);

	it.effect("`mark` waits for a later mark, and a marker that is never marked arms nothing", () => {
		const step = MemoryFileSystem.makeMarker();
		const never = MemoryFileSystem.makeMarker();
		const swap = MemoryFileSystem.makeInterleave(linkOut, { after: { marker: step, mark: 2 } });
		const idle = MemoryFileSystem.makeInterleave(linkOut, { after: { marker: never } });
		return Effect.gen(function* () {
			step.mark();
			assert.strictEqual(yield* kind, "File");
			step.mark();
			assert.strictEqual(step.marks, 2);
			assert.strictEqual(yield* kind, "SymbolicLink");
			assert.strictEqual(swap.ran, 1);
			assert.strictEqual(idle.ran, 0);
		}).pipe(Effect.provide(MemoryFileSystem.layerFaulty({ lstat: idle }).pipe(Layer.provide(everywhere(swap)))));
	});

	it.effect("path, nth and times count only calls after the mark, over every member together", () => {
		const planned = MemoryFileSystem.makeMarker();
		const change = MemoryFileSystem.makeInterleave(() => Effect.void, {
			after: { marker: planned },
			path: "/root/a.md",
			nth: 2,
			times: 2,
		});
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* kind;
			yield* read;
			planned.mark();
			yield* fs.stat("/outside/a.md");
			yield* kind;
			assert.strictEqual(change.ran, 0);
			yield* read;
			assert.strictEqual(change.ran, 1);
			yield* kind;
			assert.strictEqual(change.ran, 2);
			yield* fs.stat("/root/a.md");
			assert.strictEqual(change.ran, 2);
		}).pipe(Effect.provide(everywhere(change)));
	});

	it.effect("without a marker, a value on two members still runs once beside each", () => {
		const change = MemoryFileSystem.makeInterleave(() => Effect.void);
		return Effect.gen(function* () {
			yield* kind;
			yield* kind;
			yield* read;
			assert.strictEqual(change.ran, 2);
		}).pipe(Effect.provide(everywhere(change)));
	});

	it.effect("onEveryCall reaches every member that answers an Effect, a derived one through its own call", () => {
		const change = MemoryFileSystem.makeInterleave(() => Effect.void);
		const { exists, glob, readFileString, sink, stream, writeFileString, watch, ...rest } =
			MemoryFileSystem.makeRecorder().spies;
		for (const left of [exists, glob, readFileString, sink, stream, writeFileString, watch]) assert.isFunction(left);
		assert.sameMembers(Object.keys(MemoryFileSystem.onEveryCall(change)), Object.keys(rest));
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			assert.isTrue(yield* fs.exists("/root/a.md"));
			assert.strictEqual(change.ran, 1);
		}).pipe(Effect.provide(everywhere(change)));
	});

	it("refuses a mark that is not a positive integer", () => {
		for (const mark of [0, -1, 1.5]) {
			assert.throws(
				() =>
					MemoryFileSystem.makeInterleave(() => Effect.void, {
						after: { marker: MemoryFileSystem.makeMarker(), mark },
					}),
				RangeError,
				"interleave: after.mark",
			);
		}
	});
});
