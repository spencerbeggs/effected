// The gated fault (#1617): `MemoryFileSystem.gate(options)` is a fault value
// that holds a matching call (completing `arrived`, awaiting `release`) and
// then runs the member it intercepts, so a test stages an interleaving with
// latches instead of a count of yields.

import { assert, describe, it } from "@effect/vitest";
import { Cause, Deferred, Effect, Exit, Fiber, FileSystem, Layer, PlatformError } from "effect";
import type { MemoryFileSystemFaults } from "../src/index.js";
import { MemoryFileSystem } from "../src/index.js";

const seeded = { "/repo/a.txt": "a", "/repo/b.txt": "b" };

// A parked fiber stays unfinished however many turns the scheduler gets.
const assertParked = (fiber: Fiber.Fiber<unknown, unknown>) =>
	Effect.gen(function* () {
		for (let turn = 0; turn < 20; turn++) yield* Effect.yieldNow;
		assert.isUndefined(fiber.pollUnsafe());
	});

const busy = (path: string) =>
	PlatformError.systemError({ _tag: "Busy", module: "FileSystem", method: "readFile", pathOrDescriptor: path });

describe("MemoryFileSystem.gate", () => {
	it.effect("holds a call after it arrives and runs the real member once released", () => {
		const gate = MemoryFileSystem.gate({ path: "/repo/a.txt" });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const read = yield* Effect.forkChild(fs.readFileString("/repo/a.txt"));
			yield* Deferred.await(gate.arrived);
			// Parked: the fiber has not finished, and it will not until the gate opens.
			yield* assertParked(read);
			yield* Deferred.succeed(gate.release, undefined);
			assert.strictEqual(yield* Fiber.join(read), "a");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
	});

	it.effect("lets a call naming another path straight through while it holds one", () => {
		const gate = MemoryFileSystem.gate({ path: "/repo/a.txt" });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const held = yield* Effect.forkChild(fs.readFileString("/repo/a.txt"));
			yield* Deferred.await(gate.arrived);
			assert.strictEqual(yield* fs.readFileString("/repo/b.txt"), "b");
			yield* assertParked(held);
			yield* Deferred.succeed(gate.release, undefined);
			yield* Fiber.join(held);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
	});

	it.effect("without a path it holds every call to the member", () => {
		const gate = MemoryFileSystem.gate();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const first = yield* Effect.forkChild(fs.stat("/repo/a.txt"));
			const second = yield* Effect.forkChild(fs.stat("/repo/b.txt"));
			yield* Deferred.await(gate.arrived);
			yield* assertParked(first);
			yield* assertParked(second);
			yield* Deferred.succeed(gate.release, undefined);
			yield* Fiber.join(first);
			yield* Fiber.join(second);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { stat: gate } })));
	});

	it.effect("times: 1 parks one call and lets an overlapping second one through", () => {
		const gate = MemoryFileSystem.gate({ path: "/repo/a.txt", times: 1 });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const held = yield* Effect.forkChild(fs.realPath("/repo/a.txt"));
			yield* Deferred.await(gate.arrived);
			// The second call is not held although `release` is still pending.
			assert.strictEqual(yield* fs.realPath("/repo/a.txt"), "/repo/a.txt");
			yield* assertParked(held);
			yield* Deferred.succeed(gate.release, undefined);
			assert.strictEqual(yield* Fiber.join(held), "/repo/a.txt");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { realPath: gate } })));
	});

	it.effect("when reads a flag at each execution, so setup runs before the gate is armed", () => {
		let armed = false;
		const gate = MemoryFileSystem.gate({ when: () => armed });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			// Setup: not held.
			assert.strictEqual(yield* fs.readFileString("/repo/a.txt"), "a");
			armed = true;
			const held = yield* Effect.forkChild(fs.readFileString("/repo/b.txt"));
			yield* Deferred.await(gate.arrived);
			yield* assertParked(held);
			yield* Deferred.succeed(gate.release, undefined);
			assert.strictEqual(yield* Fiber.join(held), "b");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
	});

	it.effect("once released it stays open: a later call is never held", () => {
		const gate = MemoryFileSystem.gate();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* Deferred.succeed(gate.release, undefined);
			assert.strictEqual(yield* fs.readFileString("/repo/a.txt"), "a");
			// It held nothing, so it never arrived.
			assert.isFalse(yield* Deferred.isDone(gate.arrived));
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
	});

	it.effect("a spy on the member observes the call when it arrives, before the gate opens", () => {
		const gate = MemoryFileSystem.gate();
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const held = yield* Effect.forkChild(fs.readFile("/repo/a.txt"));
			yield* Deferred.await(gate.arrived);
			yield* assertParked(held);
			assert.deepStrictEqual(recorder.paths("readFile"), ["/repo/a.txt"]);
			yield* Deferred.succeed(gate.release, undefined);
			yield* Fiber.join(held);
			assert.deepStrictEqual(recorder.paths("readFile"), ["/repo/a.txt"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate }, spies: recorder.spies })));
	});

	it.effect("a gate on a derived member runs, once released, through the fault on its core member", () => {
		const gate = MemoryFileSystem.gate();
		const faults: MemoryFileSystemFaults = {
			readFileString: gate,
			readFile: MemoryFileSystem.failTimes(1, busy("/repo/a.txt")),
		};
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const held = yield* Effect.forkChild(Effect.flip(fs.readFileString("/repo/a.txt")));
			yield* Deferred.await(gate.arrived);
			yield* Deferred.succeed(gate.release, undefined);
			const error = yield* Fiber.join(held);
			assert.strictEqual(error.reason._tag, "Busy");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults })));
	});

	it.effect("a held call that is interrupted never runs the member", () => {
		const gate = MemoryFileSystem.gate({ path: "/repo/new.txt" });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const volume = yield* MemoryFileSystem.Volume;
			const write = yield* Effect.forkChild(fs.writeFileString("/repo/new.txt", "new"));
			yield* Deferred.await(gate.arrived);
			yield* Fiber.interrupt(write);
			yield* Deferred.succeed(gate.release, undefined);
			assert.isFalse(volume.has("/repo/new.txt"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { writeFile: gate } })));
	});

	it.effect("positive control: a released write lands", () => {
		const gate = MemoryFileSystem.gate({ path: "/repo/new.txt" });
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const volume = yield* MemoryFileSystem.Volume;
			const write = yield* Effect.forkChild(fs.writeFileString("/repo/new.txt", "new"));
			yield* Deferred.await(gate.arrived);
			assert.isFalse(volume.has("/repo/new.txt"));
			yield* Deferred.succeed(gate.release, undefined);
			yield* Fiber.join(write);
			assert.strictEqual(volume.text("/repo/new.txt"), "new");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { writeFile: gate } })));
	});

	it.effect("works in layerFaulty over any FileSystem", () => {
		const gate = MemoryFileSystem.gate({ path: "/repo/a.txt" });
		const Gated = MemoryFileSystem.layerFaulty({ stat: gate }).pipe(Layer.provide(MemoryFileSystem.layerWith(seeded)));
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const held = yield* Effect.forkChild(fs.stat("/repo/a.txt"));
			yield* Deferred.await(gate.arrived);
			yield* assertParked(held);
			yield* Deferred.succeed(gate.release, undefined);
			const info = yield* Fiber.join(held);
			assert.strictEqual(info.type, "File");
		}).pipe(Effect.provide(Gated));
	});

	it.effect("a gate on a lazy member is a wiring bug: RangeError at construction", () =>
		Effect.gen(function* () {
			const faults = { stream: MemoryFileSystem.gate() } as unknown as MemoryFileSystemFaults;
			const exit = yield* Effect.exit(MemoryFileSystem.makeWith(seeded, { faults }));
			assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) instanceof RangeError);
		}),
	);

	it("an invalid times is a RangeError", () => {
		assert.throws(() => MemoryFileSystem.gate({ times: -1 }), RangeError);
		assert.throws(() => MemoryFileSystem.gate({ times: 1.5 }), RangeError);
	});
});
