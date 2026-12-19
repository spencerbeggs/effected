// `MemoryFileSystem.interleave(run, options)`: a fault value that changes the filesystem right before or right after
// one real call, as another process could between two calls of the code under test.

import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, FileSystem, Layer } from "effect";
import type { MemoryFileSystemFaults } from "../src/index.js";
import { MemoryFileSystem } from "../src/index.js";

const seed = { "/root/a.md": "inside", "/outside/a.md": "OUTSIDE" };

/** The file at `/root/a.md` becomes a link to the one outside. */
const linkOut = (fs: FileSystem.FileSystem) =>
	fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md")));

const kind = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.lstat("/root/a.md")).pipe(
	Effect.map((info) => info.type),
);
const read = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString("/root/a.md"));

describe("MemoryFileSystem.interleave", () => {
	it.effect("by default runs before the first call that names the path, and that call sees the change", () => {
		const swap = MemoryFileSystem.interleave(linkOut, { path: "/root/a.md" });
		return Effect.gen(function* () {
			assert.strictEqual(yield* kind, "File");
			assert.strictEqual(swap.ran, 0);
			assert.strictEqual(yield* read, "OUTSIDE");
			assert.strictEqual(swap.ran, 1);
			assert.strictEqual(yield* kind, "SymbolicLink");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } })));
	});

	it.effect('at: "after" the call answers from before the change, and the next one sees it', () => {
		const swap = MemoryFileSystem.interleave(linkOut, { path: "/root/a.md", at: "after" });
		return Effect.gen(function* () {
			assert.strictEqual(yield* kind, "File");
			assert.strictEqual(swap.ran, 1);
			assert.strictEqual(yield* kind, "SymbolicLink");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { lstat: swap } })));
	});

	it.effect('at: "after" a call that fails, the change still runs and the failure is unchanged', () => {
		const create = MemoryFileSystem.interleave((fs) => fs.writeFileString("/new.txt", "late"), { at: "after" });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* Effect.flip(fs.lstat("/new.txt"))).reason._tag, "NotFound");
			assert.strictEqual(yield* fs.readFileString("/new.txt"), "late");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith({}, { faults: { lstat: create } })));
	});

	it.effect("runs once by default, whatever the call count, and `times` raises that", () => {
		const once = MemoryFileSystem.interleave(() => Effect.void);
		const twice = MemoryFileSystem.interleave(() => Effect.void, { times: 2 });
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
		const swap = MemoryFileSystem.interleave(linkOut, { path: "/root/a.md", when: () => armed });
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
		const swap = MemoryFileSystem.interleave((fs) => fs.readFile("/outside/a.md"), { times: 5 });
		return Effect.gen(function* () {
			yield* read;
			assert.strictEqual(swap.ran, 1);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } })));
	});

	it.effect("nth starts at a later matching call, counted afresh for each build", () => {
		const swap = MemoryFileSystem.interleave(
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
		const broken = MemoryFileSystem.interleave((fs) => fs.remove("/missing"));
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
				const swap = MemoryFileSystem.interleave(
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
		assert.throws(() => MemoryFileSystem.interleave(() => Effect.void, { times: -1 }), RangeError, "interleave: times");
		for (const nth of [0, -1, 1.5]) {
			assert.throws(() => MemoryFileSystem.interleave(() => Effect.void, { nth }), RangeError, "interleave: nth");
		}
		const swap = MemoryFileSystem.interleave(() => Effect.void);
		// @ts-expect-error a Stream-returning member takes no interleave
		const faults: MemoryFileSystemFaults = { watch: swap };
		assert.throws(() => Effect.runSync(MemoryFileSystem.makeWith({}, { faults })), RangeError, '"watch"');
	});
});
