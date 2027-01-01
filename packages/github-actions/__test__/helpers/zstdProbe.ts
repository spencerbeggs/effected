// The live cache asks `zstd --quiet --version` which method to compress with, so a suite over the real spawner would
// pass or fail with the machine it runs on. This takes the answer out of the machine's hands.
import { ScriptedSpawner } from "@effected/commands/testing";
import { Effect, Layer } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** `spawner` on a runner with no `zstd`: the cache picks gzip. Every other command reaches `spawner`. */
export const withoutZstd = <E, R>(
	spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner, E, R>,
): Layer.Layer<ChildProcessSpawner.ChildProcessSpawner, E, R> =>
	Layer.effect(
		ChildProcessSpawner.ChildProcessSpawner,
		Effect.map(ChildProcessSpawner.ChildProcessSpawner, (inner) =>
			ChildProcessSpawner.make((command) =>
				ChildProcess.isStandardCommand(command) && command.command === "zstd"
					? Effect.fail(ScriptedSpawner.notFound("zstd"))
					: inner.spawn(command),
			),
		),
	).pipe(Layer.provide(spawner));
