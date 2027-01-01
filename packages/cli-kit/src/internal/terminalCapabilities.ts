import * as TerminalEnv from "@effected/env/TerminalEnv";
import * as Config from "effect/Config";
import { TerminalCapabilities } from "effect/cli";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

/**
 * Installs core's `TerminalCapabilities` from the ambient `TerminalEnv`, through `TerminalEnv.makeCapabilities`, so core's
 * own colour decision follows the kit's rule. `TERM` is read through `Config`, and a read that fails counts as unset.
 *
 * @remarks
 * It lives here rather than in `@effected/env` because `effect/cli` exports the reference only through its barrel,
 * and a value import there would load that barrel for every env consumer. `CliInteractive.layer`, built over it,
 * then holds `canPrompt` at `true`.
 *
 * @internal
 */
export const capabilitiesLayer: Layer.Layer<never, never, TerminalEnv.TerminalEnv> = Layer.effect(
	TerminalCapabilities.TerminalCapabilities,
	Effect.gen(function* () {
		const terminal = yield* TerminalEnv.TerminalEnv;
		const term = yield* Config.option(Config.String("TERM")).pipe(Effect.orElseSucceed(() => Option.none<string>()));
		return TerminalEnv.makeCapabilities(terminal, Option.getOrUndefined(term));
	}),
);
