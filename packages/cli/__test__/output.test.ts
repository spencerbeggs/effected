import { assert, describe, it } from "@effect/vitest";
import { CliInteractive } from "@effected/cli-kit";
import { Audience } from "@effected/env";
import { Cause, Effect, Exit, Option, Runtime } from "effect";
import { ConflictingLevelError, resolveOutput } from "../src/commands/output.js";

type Format = "human" | "json";

const resolve = (
	audience: "human" | "ci" | "agent",
	interactive: boolean,
	input: { readonly quiet?: boolean; readonly verbose?: boolean; readonly format?: Format },
) =>
	resolveOutput({
		quiet: input.quiet ?? false,
		verbose: input.verbose ?? false,
		format: Option.fromNullishOr(input.format),
	}).pipe(Effect.provideService(CliInteractive, interactive), Effect.provide(Audience.layerTest(audience)));

describe("resolveOutput", () => {
	it.effect("a person at a terminal reading human output gets the live terminal setting", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve("human", true, { format: "human" }), {
				setting: "terminal",
				level: "default",
				format: "human",
				live: true,
			});
		}),
	);

	it.effect("--quiet at a terminal keeps the setting and turns the live view off", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve("human", true, { format: "human", quiet: true }), {
				setting: "terminal",
				level: "quiet",
				format: "human",
				live: false,
			});
		}),
	);

	it.effect("--format json at a terminal is plain, with no live view", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve("human", true, { format: "json" }), {
				setting: "plain",
				level: "default",
				format: "json",
				live: false,
			});
		}),
	);

	it.effect("a person with no terminal is plain, and --verbose is the verbose level", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve("human", false, { format: "human", verbose: true }), {
				setting: "plain",
				level: "verbose",
				format: "human",
				live: false,
			});
		}),
	);

	it.effect("the ci audience is the ci setting", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve("ci", false, { format: "human" }), {
				setting: "ci",
				level: "default",
				format: "human",
				live: false,
			});
		}),
	);

	it.effect("the agent audience is the agent setting, and its format defaults to json", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve("agent", false, {}), {
				setting: "agent",
				level: "default",
				format: "json",
				live: false,
			});
		}),
	);

	it.effect("an agent at an interactive terminal is still the agent setting", () =>
		Effect.gen(function* () {
			const output = yield* resolve("agent", true, { format: "human" });
			assert.strictEqual(output.setting, "agent");
			assert.isFalse(output.live);
		}),
	);

	it.effect("--quiet with --verbose is a usage error that exits 64", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(resolve("human", true, { format: "human", quiet: true, verbose: true }));
			if (!Exit.isFailure(exit)) return assert.fail("both flags were accepted");
			const error = Cause.squash(exit.cause);
			assert.instanceOf(error, ConflictingLevelError);
			assert.strictEqual((error as { readonly [Runtime.errorExitCode]?: number })[Runtime.errorExitCode], 64);
			assert.include((error as ConflictingLevelError).message, "--quiet");
			assert.include((error as ConflictingLevelError).message, "--verbose");
		}),
	);
});
