import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";

/**
 * The variable `GitFixture.recordSpawns` reads a `Git` member's own spawn directory from: while
 * {@link CurrentSpawnTrace} is on, every spawn sets it to the `cwd` it runs in, and the recorder names it in
 * `GIT_TRACE2_ENV_VARS`, so git writes it into the spawn's trace2 stream, and every child git starts inherits it.
 *
 * @internal
 */
export const SPAWN_CWD_VAR = "EFFECTED_GIT_SPAWN_CWD";

/**
 * Whether the spawns in scope carry {@link SPAWN_CWD_VAR}. Off by default; only `GitFixture.recordSpawns` turns it
 * on, around the effect it records. Package-internal: the shape of a recorded spawn is the public contract.
 *
 * @internal
 */
export const CurrentSpawnTrace = Context.Reference<boolean>("@effected/git/SpawnTrace", {
	defaultValue: () => false,
});

/**
 * The effect to run just before each git process in scope starts, given the arguments the process is started with.
 * Unset by default; only `GitFixture.layerWith`'s `beforeSpawn` sets it. Package-internal: the option is the public
 * contract.
 *
 * @internal
 */
export const CurrentBeforeSpawn = Context.Reference<((argv: ReadonlyArray<string>) => Effect.Effect<void>) | undefined>(
	"@effected/git/BeforeSpawn",
	{
		defaultValue: () => undefined,
	},
);
