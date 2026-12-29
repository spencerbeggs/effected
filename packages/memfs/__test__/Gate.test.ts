// The gated fault (#1617): `MemoryFileSystem.makeGate(options)` is a fault value
// that holds a matching call (completing `arrived`, awaiting `release`) and
// then runs the member it intercepts, so a test stages an interleaving with
// latches instead of a count of yields.

import { assert, describe, it } from "@effect/vitest";
import { Cause, Deferred, Effect, Exit, Fiber, FileSystem, Layer, PlatformError, Semaphore } from "effect";
import * as MemoryFileSystem from "../src/MemoryFileSystem.js";

const seeded = { "/repo/a.txt": "a", "/repo/b.txt": "b" };

// A parked fiber stays unfinished however many turns the scheduler gets.
const assertParked = (fiber: Fiber.Fiber<unknown, unknown>) =>
	Effect.gen(function* () {
		for (let turn = 0; turn < 20; turn++) yield* Effect.yieldNow;
		assert.isUndefined(fiber.pollUnsafe());
	});

const busy = (path: string) =>
	PlatformError.systemError({ _tag: "Busy", module: "FileSystem", method: "readFile", pathOrDescriptor: path });

describe("MemoryFileSystem.makeGate", () => {
	it.effect("holds a call after it arrives and runs the real member once released", () => {
		const gate = MemoryFileSystem.makeGate({ path: "/repo/a.txt" });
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
		const gate = MemoryFileSystem.makeGate({ path: "/repo/a.txt" });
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
		const gate = MemoryFileSystem.makeGate();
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
		const gate = MemoryFileSystem.makeGate({ path: "/repo/a.txt", times: 1 });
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
		const gate = MemoryFileSystem.makeGate({ when: () => armed });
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
		const gate = MemoryFileSystem.makeGate();
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* Deferred.succeed(gate.release, undefined);
			assert.strictEqual(yield* fs.readFileString("/repo/a.txt"), "a");
			// It held nothing, so it never arrived.
			assert.isFalse(yield* Deferred.isDone(gate.arrived));
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
	});

	it.effect("a spy on the member observes the call when it arrives, before the gate opens", () => {
		const gate = MemoryFileSystem.makeGate();
		const recorder = MemoryFileSystem.makeRecorder();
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
		const gate = MemoryFileSystem.makeGate();
		const faults: MemoryFileSystem.Faults = {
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
		const gate = MemoryFileSystem.makeGate({ path: "/repo/new.txt" });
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
		const gate = MemoryFileSystem.makeGate({ path: "/repo/new.txt" });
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
		const gate = MemoryFileSystem.makeGate({ path: "/repo/a.txt" });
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
			const faults = { stream: MemoryFileSystem.makeGate() } as unknown as MemoryFileSystem.Faults;
			const exit = yield* Effect.exit(MemoryFileSystem.makeWith(seeded, { faults }));
			assert.isTrue(Exit.isFailure(exit) && Cause.squash(exit.cause) instanceof RangeError);
		}),
	);

	describe("calls, peak and arrivedWhileHolding", () => {
		it.effect("callsTo counts one path's calls, held or not, and each event's share is readable", () => {
			const gate = MemoryFileSystem.makeGate({ path: "/repo/a.txt", times: 1 });
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const held = yield* Effect.forkChild(fs.realPath("/repo/a.txt"), { startImmediately: true });
				// The held call already counts toward its path.
				assert.strictEqual(gate.callsTo("/repo/a.txt"), 1);
				yield* fs.realPath("/repo/b.txt");
				yield* Deferred.succeed(gate.release, undefined);
				yield* Fiber.join(held);
				const before = gate.callsTo("/repo/a.txt");
				yield* fs.realPath("/repo/a.txt");
				yield* fs.realPath("/repo/a.txt");
				// The event's own share, read at a mark.
				assert.strictEqual(gate.callsTo("/repo/a.txt") - before, 2);
				assert.strictEqual(gate.callsTo("/repo/a.txt"), 3);
				assert.strictEqual(gate.callsTo("/repo/b.txt"), 1);
				assert.strictEqual(gate.callsTo("/repo/none.txt"), 0);
				assert.strictEqual(gate.calls, 4);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { realPath: gate } })));
		});

		it.effect("callsTo counts a call under each path it names, once per path", () => {
			const gate = MemoryFileSystem.makeGate({ times: 0 });
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				yield* fs.copyFile("/repo/a.txt", "/repo/c.txt");
				assert.strictEqual(gate.callsTo("/repo/a.txt"), 1);
				assert.strictEqual(gate.callsTo("/repo/c.txt"), 1);
				assert.strictEqual(gate.calls, 1);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { copyFile: gate } })));
		});

		it.effect("calls counts only the gated member's calls, so a call that never reaches it leaves zero", () => {
			const gate = MemoryFileSystem.makeGate({ times: 0 });
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				yield* fs.stat("/repo/a.txt");
				// No call reached realPath: peak and the record are as clean as a serialized run.
				assert.strictEqual(gate.calls, 0);
				assert.strictEqual(gate.peak, 0);
				assert.deepStrictEqual(gate.arrivedWhileHolding, []);
				yield* fs.realPath("/repo/a.txt");
				assert.strictEqual(gate.calls, 1);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { realPath: gate } })));
		});

		// Two realPath lookups behind an optional one-permit lock. Each is forked with
		// startImmediately, so it runs until it reaches the gate or blocks on the lock
		// before the fork returns: the second has had its chance before the release.
		const twoLookups = (serialized: boolean) =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const lock = yield* Semaphore.make(1);
				const lookup = (path: string) => (serialized ? lock.withPermits(1)(fs.realPath(path)) : fs.realPath(path));
				const first = yield* Effect.forkChild(lookup("/repo/a.txt"), { startImmediately: true });
				const second = yield* Effect.forkChild(lookup("/repo/b.txt"), { startImmediately: true });
				return { first, second };
			});

		it.effect("serialized calls: nothing arrives while the first is held, and the peak is 1", () => {
			const gate = MemoryFileSystem.makeGate({ times: 1 });
			return Effect.gen(function* () {
				const { first, second } = yield* twoLookups(true);
				assert.isTrue(yield* Deferred.isDone(gate.arrived));
				yield* Deferred.succeed(gate.release, undefined);
				assert.strictEqual(yield* Fiber.join(first), "/repo/a.txt");
				assert.strictEqual(yield* Fiber.join(second), "/repo/b.txt");
				assert.deepStrictEqual(gate.arrivedWhileHolding, []);
				assert.strictEqual(gate.peak, 1);
				assert.strictEqual(gate.calls, 2);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { realPath: gate } })));
		});

		it.effect("overlapping calls: the second is recorded as arriving while the first is held", () => {
			const gate = MemoryFileSystem.makeGate({ times: 1 });
			return Effect.gen(function* () {
				const { first, second } = yield* twoLookups(false);
				// Past `times`, the second ran through at once, and was recorded as it arrived.
				assert.strictEqual(yield* Fiber.join(second), "/repo/b.txt");
				assert.deepStrictEqual(
					gate.arrivedWhileHolding.map((call) => [call.method, call.paths]),
					[["realPath", ["/repo/b.txt"]]],
				);
				yield* Deferred.succeed(gate.release, undefined);
				yield* Fiber.join(first);
				assert.strictEqual(gate.peak, 2);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { realPath: gate } })));
		});

		it.effect("a call the gate also holds is recorded, and every held call counts toward the peak", () => {
			const gate = MemoryFileSystem.makeGate();
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const fibers = [];
				for (const path of ["/repo/a.txt", "/repo/b.txt", "/repo/a.txt"]) {
					fibers.push(yield* Effect.forkChild(fs.stat(path), { startImmediately: true }));
				}
				for (const fiber of fibers) assert.isUndefined(fiber.pollUnsafe());
				yield* Deferred.succeed(gate.release, undefined);
				yield* Fiber.joinAll(fibers);
				assert.deepStrictEqual(
					gate.arrivedWhileHolding.map((call) => call.paths),
					[["/repo/b.txt"], ["/repo/a.txt"]],
				);
				assert.strictEqual(gate.peak, 3);
				assert.strictEqual(gate.calls, 3);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { stat: gate } })));
		});

		it.effect("times: 0 holds nothing and still counts: sequential calls peak at 1", () => {
			const gate = MemoryFileSystem.makeGate({ times: 0 });
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				yield* fs.readFileString("/repo/a.txt");
				yield* fs.readFileString("/repo/b.txt");
				assert.strictEqual(gate.peak, 1);
				assert.strictEqual(gate.calls, 2);
				assert.deepStrictEqual(gate.arrivedWhileHolding, []);
				assert.isFalse(yield* Deferred.isDone(gate.arrived));
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
		});

		it.effect("an interrupted held call stops counting, so a later call is not recorded", () => {
			const gate = MemoryFileSystem.makeGate({ times: 1 });
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const held = yield* Effect.forkChild(fs.readFile("/repo/a.txt"), { startImmediately: true });
				yield* Fiber.interrupt(held);
				yield* fs.readFile("/repo/b.txt");
				assert.deepStrictEqual(gate.arrivedWhileHolding, []);
				assert.strictEqual(gate.peak, 1);
			}).pipe(Effect.provide(MemoryFileSystem.layerWith(seeded, { faults: { readFile: gate } })));
		});

		it("a fresh gate reports nothing", () => {
			const gate = MemoryFileSystem.makeGate();
			assert.strictEqual(gate.peak, 0);
			assert.deepStrictEqual(gate.arrivedWhileHolding, []);
		});
	});

	it("an invalid times is a RangeError", () => {
		assert.throws(() => MemoryFileSystem.makeGate({ times: -1 }), RangeError);
		assert.throws(() => MemoryFileSystem.makeGate({ times: 1.5 }), RangeError);
	});
});
