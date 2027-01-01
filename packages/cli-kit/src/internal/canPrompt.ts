import type * as TerminalEnv from "@effected/env/TerminalEnv";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

/**
 * Whether the terminal facts let a run prompt: a terminal on standard input and on standard output, and a `TERM` that
 * is not `dumb`. A dumb terminal is a terminal, but it cannot move the cursor or take synchronized output, which every
 * redrawing prompt and screen needs. `TERM` is read through `Config` (never `process`), and only when both streams are
 * terminals; a read that fails counts as unset, as the env package treats every read.
 *
 * @internal
 */
export const canPrompt = (terminal: TerminalEnv.Shape): Effect.Effect<boolean> =>
	terminal.stdinIsTerminal && terminal.stdout.isTerminal
		? Effect.map(
				Config.option(Config.String("TERM")).pipe(Effect.orElseSucceed(() => Option.none<string>())),
				(term) => !(Option.isSome(term) && term.value === "dumb"),
			)
		: Effect.succeed(false);
