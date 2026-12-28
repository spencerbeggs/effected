import type * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import type { Param } from "effect/cli";
import { CliConfig, GlobalFlag, Prompt } from "effect/cli";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Terminal from "effect/Terminal";
import { Cancelled } from "./Cancelled.js";
import { CliInteractive } from "./CliInteractive.js";
import { answerWithoutPerson } from "./internal/fallbackAnswer.js";
import { WizardDropped } from "./internal/wizardGate.js";

/**
 * Which missing parameter a fallback stands in for, so a non-interactive run can fail with core's own error.
 *
 * @public
 */
export type CliPromptTarget = { readonly flag: string } | { readonly argument: string };

/**
 * Options for {@link CliPrompt.fallback}.
 *
 * @public
 */
export type CliPromptFallbackOptions<A> = CliPromptTarget & {
	/** The value to use when the run is not interactive. Without it a non-interactive run fails as missing. */
	readonly otherwise?: A;
};

/**
 * Prompts that know whether there is a person to ask.
 *
 * @public
 */
export class CliPrompt {
	private constructor() {}

	/**
	 * A fallback for `Flag.withFallbackPrompt` or `Argument.withFallbackPrompt` that only prompts when the run is
	 * interactive.
	 *
	 * @remarks
	 * Interactive (`CliInteractive`): the prompt runs and its answer is used. Not interactive: `otherwise` is used
	 * when given, and the terminal is never read; without it the parameter fails as missing, exactly as it would
	 * with no fallback, so core renders its own message and `CliRuntime.main` exits `64`. Name the parameter with
	 * `flag` (the name without dashes, as given to `Flag.String`) or `argument` so that error can be built.
	 *
	 * Why the prompt runs inside this function rather than being handed back to core: core's
	 * `withFallbackPrompt` turns a quit, such as Ctrl-C, into the original missing-parameter error, which would
	 * exit `64` as if the flag had been forgotten. Here a quit is `Cancelled` with reason `interrupt`, exit `130`.
	 * It is raised as a defect because core's parse step turns every typed failure into a usage error. Core then
	 * runs the already-answered `Prompt.succeed` it is handed. Because it travels as a defect, a handler's
	 * `Effect.catchTag("Cancelled", ...)` cannot see it, and only `CliRuntime.main` (or
	 * `CliRuntime.reportFailures`) renders it as one line with exit `130`; under a bare `runMain` it prints a
	 * stack.
	 *
	 * Core runs `Prompt.run` on the answered prompt it is handed, and an answered prompt never reads the terminal's
	 * input (core acquires it only when a prompt needs a key), so piped stdin is left untouched without any gate.
	 * `CliPrompt.gateTerminal`, which `CliEnv.layer` installs, covers the prompts this function does not wrap.
	 *
	 * Core calls a fallback only when its `TerminalCapabilities.canPrompt` is `true`, and its own default decides that
	 * from the process's terminal, so in a piped run it would fail the parameter as missing without calling this
	 * function and `otherwise` would be lost. `CliInteractive.layer` and `CliInteractive.layerTest` (and so
	 * `CliEnv.layer`) hold `canPrompt` at `true` for that reason: the decision is `CliInteractive`'s, made here. A
	 * `TerminalCapabilities` with `canPrompt: false` provided inside the program bypasses this fallback again, and a
	 * program that sets `CliInteractive` with neither layer keeps core's own gate.
	 *
	 * @param prompt - the prompt to show
	 * @param options - the parameter it stands in for, and the non-interactive default
	 */
	static readonly fallback = <A>(
		prompt: Prompt.Prompt<A>,
		options: CliPromptFallbackOptions<A>,
	): Param.FallbackPrompt<A> =>
		Effect.gen(function* () {
			if (yield* CliInteractive) {
				const answer = yield* Prompt.run(prompt).pipe(
					Effect.catchTag("QuitError", () => Effect.die(new Cancelled({ reason: "interrupt" }))),
				);
				return Prompt.succeed(answer);
			}
			return yield* answerWithoutPerson(options);
		});

	/**
	 * Gates core's `Terminal` on `CliInteractive`, so a run that is not interactive never touches the real one.
	 *
	 * @remarks
	 * A prompt that needs a key reads the terminal's input, and the real Node terminal then attaches a readline to
	 * stdin, which drops piped input and puts a TTY stdin into raw mode. Core's `withFallbackPrompt`, a `Prompt.run`
	 * in a handler and the command wizard all do so whether or not anyone is there to answer. Not interactive, this
	 * terminal's input is an already-ended queue, its `readLine` fails as quit and its `display` writes nothing, so
	 * any such prompt is quit at once and the real terminal is never read. Its `columns`, `rows` and `size` always come
	 * from the real one, so layout keeps working. Interactive, every call passes through to the real terminal.
	 *
	 * The decision is made on every call, not when the layer is built, so a scope that narrows `CliInteractive`
	 * later, such as an audience flag under `CliAudience.runWith`, gates it too.
	 *
	 * It requires the real `Terminal`. `CliEnv.layer` installs it, after `TerminalEnv` is built from the real
	 * terminal, so consumers do not compose it.
	 */
	static readonly gateTerminal: Layer.Layer<Terminal.Terminal, never, Terminal.Terminal> = Layer.effect(
		Terminal.Terminal,
		Effect.gen(function* () {
			const real = yield* Terminal.Terminal;
			const endedInput = Effect.map(Queue.unbounded<Terminal.UserInput, Cause.Done>(), (queue) => {
				Queue.endUnsafe(queue);
				return queue;
			});
			return Terminal.make({
				columns: real.columns,
				rows: real.rows,
				size: real.size,
				readInput: Effect.flatMap(CliInteractive, (interactive) => (interactive ? real.readInput : endedInput)),
				readLine: Effect.flatMap(CliInteractive, (interactive) =>
					interactive ? real.readLine : Effect.fail(new Terminal.QuitError({})),
				),
				display: (text) =>
					Effect.flatMap(CliInteractive, (interactive) => (interactive ? real.display(text) : Effect.void)),
			});
		}),
	);

	/**
	 * Drops core's `--wizard` built-in flag when the run is not interactive.
	 *
	 * @remarks
	 * The wizard prompts, so offering it without a terminal only leads to a dead end. With the flag gone, core
	 * treats `--wizard` as an unknown flag, a usage error that exits `64`, and lists it nowhere in `--help`.
	 * The layer reads `CliInteractive` and the ambient `CliConfig` when it is built, so provide those first, for
	 * example `CliPrompt.gateWizard.pipe(Layer.provide(CliInteractive.layer))`. It filters the ambient `CliConfig`,
	 * so a consumer's own `builtIns` survive, and returns it untouched when interactive. An audience flag read
	 * later is covered by `CliAudience.runWith`, which drops the wizard too. When this layer removes the flag it records
	 * that it did, so `runWith` puts it back only when a flag turns interactivity on where this took it away: a
	 * consumer who never had `Wizard` in their `builtIns` keeps it out.
	 */
	static readonly gateWizard: Layer.Layer<never> = Layer.effectContext(
		Effect.gen(function* () {
			// The ambient config, never core's full list: a consumer's own `builtIns` (from `CliConfig.layer`) survive.
			const ambient = yield* CliConfig.CliConfig;
			const unchanged = Context.make(CliConfig.CliConfig, ambient);
			if ((yield* CliInteractive) || !ambient.builtIns.includes(GlobalFlag.Wizard)) return unchanged;
			// The config this produced is recorded, as that exact object, so an audience flag that later makes the run
			// interactive restores the wizard only into this one and never into a config someone else provided.
			const dropped = CliConfig.make({ builtIns: ambient.builtIns.filter((flag) => flag !== GlobalFlag.Wizard) });
			return Context.make(CliConfig.CliConfig, dropped).pipe(Context.add(WizardDropped, dropped));
		}),
	);
}
