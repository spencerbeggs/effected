import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";

/**
 * Faults a test puts into a `ChildProcessSpawner` it already has, real or scripted.
 *
 * @remarks
 * Workspace-only: not re-exported through `@effected/plugin/testing`.
 */
export class SpawnFaults {
	private constructor() {}

	/**
	 * `spawner`, wrapped so the scope of each spawn holds one more finalizer, which dies with `defect` as the scope
	 * closes.
	 *
	 * @remarks
	 * The shape of a release that throws. Core then puts the finalizer's `Die` beside whatever the spawn's scope failed
	 * with and elects that failure to a defect too, so a test of this path proves that a failure is classified, and kept
	 * out of a span, wherever it sits in the cause and not only as a typed failure. `when` picks the spawns that get the
	 * finalizer (every spawn when omitted), for a program whose earlier spawns, a version probe say, must succeed.
	 *
	 * `before` runs in the finalizer before it dies, while the scope closes and nothing can interrupt it. A test gates it
	 * on a `Deferred` pair to interrupt the program at that moment, so the interruption is pending when the finalizer
	 * dies: the third condition under which core runs no recovery handler of an interruptible region.
	 *
	 * @param spawner - The spawner layer to wrap, such as a `ScriptedSpawner`'s `layer` or a platform layer.
	 * @param options - `defect`, what the finalizer dies with (default `"finalizer defect"`), `when`, and `before`.
	 */
	static readonly dyingFinalizer = <E, R>(
		spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner, E, R>,
		options: {
			readonly defect?: unknown;
			readonly when?: (command: ChildProcess.Command) => boolean;
			readonly before?: Effect.Effect<void>;
		} = {},
	): Layer.Layer<ChildProcessSpawner.ChildProcessSpawner, E, R> =>
		Layer.effect(
			ChildProcessSpawner.ChildProcessSpawner,
			Effect.map(ChildProcessSpawner.ChildProcessSpawner, (inner) =>
				ChildProcessSpawner.make((command) =>
					options.when === undefined || options.when(command)
						? Effect.andThen(
								Effect.addFinalizer(() =>
									Effect.andThen(options.before ?? Effect.void, Effect.die(options.defect ?? "finalizer defect")),
								),
								inner.spawn(command),
							)
						: inner.spawn(command),
				),
			),
		).pipe(Layer.provide(spawner));
}
