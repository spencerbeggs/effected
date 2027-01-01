import { Audience, CiName, ColorLevel, EnvOverride, InnermostAgent, RuntimeEnv, Sgr, ShellExports, TerminalEnv } from "@effected/env";
import { Effect, Layer, Schema } from "effect";

// No return annotations: the emitted declarations have to name the classes and the unions themselves.
export const audience = Effect.map(Audience.Audience, (answer) => answer);
export const innermost = Effect.map(InnermostAgent.InnermostAgent, (answer) => answer);
export const snapshot = Effect.map(RuntimeEnv.CurrentRuntimeEnv, (env) => env);
export const agents = Effect.map(RuntimeEnv.CurrentRuntimeEnv, (env) => env.agents);
export const environment = Audience.layer({ envVar: "TOOL_AUDIENCE" }).pipe(
	Layer.provideMerge(RuntimeEnv.layer),
	Layer.provideMerge(TerminalEnv.layer()),
);
export const tests = (overrides: RuntimeEnv.Overrides, options: TerminalEnv.TestOptions) =>
	Layer.mergeAll(RuntimeEnv.layerTest(overrides), TerminalEnv.layerTest(options), Audience.layerTest("agent"));
export const exported = (text: string) => ShellExports.parse(text);
export const quoted = (value: string, options: ShellExports.QuoteOptions) => ShellExports.quoteResult(value, options);
export const override = EnvOverride.readOutcome({ envVar: "TOOL_MODE", accepts: { agent: ["json"], human: ["pretty"], ci: ["plain"] } });
export const painted = (level: ColorLevel.ColorLevel, style: Sgr.Style) => Sgr.paint(level, style, "text");
export const provider = (name: CiName.CiName) => name === "github-actions";
export const isSnapshot = Schema.is(RuntimeEnv.RuntimeEnv);
