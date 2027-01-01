import * as Audience from "@effected/env/Audience";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import * as Context from "effect/Context";
import { TerminalCapabilities } from "effect/cli";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { canPrompt } from "./internal/canPrompt.js";

/**
 * Whether this run may prompt a person: a human audience, with a terminal on
 * both standard input and standard output, and a `TERM` that is not `dumb`.
 *
 * @remarks
 * A `Context.Reference`, not a `Context.Service`, for three reasons. It is one
 * boolean with a safe default, which is what a reference is for. A scoped
 * override, {@link CliInteractive.unless}, is a plain
 * `Effect.provideService`, so a command can switch prompting off for one
 * subtree without a layer. And forgetting to provide it is not a type error
 * but a harmless answer, since it reads `false` when no layer is provided: a
 * program that never wired it refuses to prompt rather than hanging on a
 * terminal that is not there. Read it with `yield* CliInteractive`.
 *
 * Because a reference's key type is `never`, {@link CliInteractive.layer} and
 * {@link CliInteractive.layerTest} are typed `Layer<never>`: they set the
 * reference rather than provide a service.
 *
 * Both layers also hold core's `TerminalCapabilities.canPrompt` at `true`,
 * keeping its `canColor` and `canAnimate` as they find them. Core skips a
 * `Flag.withFallbackPrompt` or `Argument.withFallbackPrompt` fallback entirely
 * when `canPrompt` is `false`, and decides that from the process's own
 * terminal, so a kit fallback (`CliPrompt.fallback`, `CliUi.fallback`) would
 * never be called in a piped run and its `otherwise` would be lost. With the
 * gate held open, this reference makes the prompt decision instead: the kit's
 * fallbacks answer without a person when it is `false`, and
 * `CliPrompt.gateTerminal` quits any other prompt at once. A
 * `TerminalCapabilities` with `canPrompt: false` provided inside the program,
 * under these layers, bypasses the kit's fallbacks again: the parameter fails
 * as missing even when an `otherwise` is given.
 *
 * @public
 */
export class CliInteractive extends Context.Reference<boolean>("@effected/cli-kit/CliInteractive", {
	defaultValue: () => false,
}) {
	/**
	 * Decide from the audience and the terminal: `true` only for a human audience with a terminal on both
	 * standard input and standard output, and a `TERM` that is not `dumb`.
	 *
	 * @remarks
	 * A dumb terminal is a terminal, but it cannot move the cursor or take synchronized output, which a prompt or a
	 * screen redrawing in place needs: it gets what a pipe gets. `TERM` is read through the ambient `ConfigProvider`,
	 * as `@effected/env` reads the environment, so it adds no requirement; a test fixes it with
	 * `Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ TERM: "dumb" }))`.
	 *
	 * It also holds core's `TerminalCapabilities.canPrompt` at `true`; see {@link CliInteractive}.
	 *
	 * Bind the layer to a constant and provide it once; `Audience` and `TerminalEnv` come from `@effected/env`.
	 */
	static readonly layer: Layer.Layer<never, never, Audience.Audience | TerminalEnv.TerminalEnv> = Layer.effectContext(
		Effect.gen(function* () {
			const audience = yield* Audience.Audience;
			const terminal = yield* TerminalEnv.TerminalEnv;
			return yield* decided(audience.kind === "human" && (yield* canPrompt(terminal)));
		}),
	);

	/**
	 * A fixed answer that needs nothing. It holds core's `canPrompt` open too, as {@link CliInteractive.layer} does.
	 *
	 * @param value - whether the run is interactive
	 */
	static readonly layerTest = (value: boolean): Layer.Layer<never> => Layer.effectContext(decided(value));

	/**
	 * Run `self` with interactivity switched off when `condition` holds.
	 *
	 * @remarks
	 * It only narrows: `unless(false)` leaves the current value alone and never turns interactivity on, so a
	 * non-interactive scope stays non-interactive. The outer value is restored when `self` ends, whether it
	 * succeeds, fails or is interrupted.
	 *
	 * A flag that resolves the audience (`--human`, under `CliAudience.runWith` or `provide`) recomputes interactivity
	 * from the terminal facts, so it can override an outer `unless` or a `layerTest(false)`: those narrow the
	 * environment's answer, and the flag is a later, explicit one.
	 *
	 * @param condition - `true` to switch prompting off for `self`
	 */
	static readonly unless =
		(condition: boolean) =>
		<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
			Effect.gen(function* () {
				const current = yield* CliInteractive;
				return yield* Effect.provideService(self, CliInteractive, current && !condition);
			});
}

/**
 * The context the two layers set: the decision, and core's capabilities as they are found with `canPrompt` held at
 * `true`, so core always hands a missing parameter to its fallback and the kit's decision governs.
 */
const decided = (interactive: boolean): Effect.Effect<Context.Context<never>> =>
	Effect.map(TerminalCapabilities.TerminalCapabilities, (capabilities) =>
		Context.make(CliInteractive, interactive).pipe(
			Context.add(TerminalCapabilities.TerminalCapabilities, { ...capabilities, canPrompt: true }),
		),
	);
