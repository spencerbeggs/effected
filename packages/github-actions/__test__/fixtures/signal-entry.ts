// An action entry point for the signal tests in `Action.signals.int.test.ts`,
// run as a real `node` process: `node --import <SourceProcess.register> signal-entry.ts <dir> <mode>`.
//
// It calls `Action.run` on a program that holds a scoped resource, writes
// `<dir>/ready` once the resource is held, and then waits on an hour-long timer. The test
// signals it and reads what the finalizers left in `<dir>`.
//
// Modes:
// - `scoped`: the finalizer writes `<dir>/marker`.
// - `spawn`: also spawns `sleep 300` through core's `ChildProcessSpawner` under
//   the program's scope and writes its pid to `<dir>/child.pid`.
// - `slow`: the finalizer appends `start` to `<dir>/finalizer.log`, writes
//   `<dir>/finalizing`, waits until the test creates `<dir>/release`, then
//   appends `end` and writes the marker. The test sends its second signal in
//   between.
// - `post`: a post-shaped entry: it reads what main saved under
//   `saved-by-main` from `ActionState` and writes it to `<dir>/state` before
//   holding the resource.
// - `opt-out`: `scoped` run with `interruptOnSignal: false`.
import { Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Action } from "../../src/Action.js";
import { ActionState } from "../../src/ActionState.js";

const [dir = "", mode = "scoped"] = process.argv.slice(2);

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = (name: string): string => path.join(dir, name);

	if (mode === "post") {
		const state = yield* ActionState;
		yield* fs.writeFileString(file("state"), yield* state.get("saved-by-main", Schema.String));
	}

	const waitForRelease: Effect.Effect<void> = fs.exists(file("release")).pipe(
		Effect.orDie,
		Effect.flatMap((released) => (released ? Effect.void : Effect.sleep("20 millis").pipe(Effect.andThen(waitForRelease)))),
	);

	yield* Effect.addFinalizer(() =>
		(mode === "slow"
			? Effect.gen(function* () {
					yield* fs.writeFileString(file("finalizer.log"), "start\n", { flag: "a" });
					yield* fs.writeFileString(file("finalizing"), "");
					yield* waitForRelease;
					yield* fs.writeFileString(file("finalizer.log"), "end\n", { flag: "a" });
					yield* fs.writeFileString(file("marker"), "finalized");
				})
			: fs.writeFileString(file("marker"), "finalized")
		).pipe(Effect.orDie),
	);

	if (mode === "spawn") {
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const handle = yield* spawner.spawn(ChildProcess.make("sleep", ["300"]));
		yield* fs.writeFileString(file("child.pid"), String(handle.pid));
	}

	yield* fs.writeFileString(file("ready"), "");
	// A timer, not `Effect.never`: `Action.run` holds nothing open, so a program
	// waiting on nothing leaves Node an empty loop and it exits with 13.
	return yield* Effect.sleep("1 hour");
}).pipe(Effect.scoped);

await Action.run(program, { interruptOnSignal: mode !== "opt-out" });
