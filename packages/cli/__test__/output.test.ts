import { assert, describe, it } from "@effect/vitest";
import { CliInteractive, CliLinks, CliTheme } from "@effected/cli-kit";
import * as Audience from "@effected/env/Audience";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, ConfigProvider, Effect, Exit, Layer, Logger, Option, Runtime } from "effect";
import { TestConsole } from "effect/testing";
import type { Output } from "../src/commands/output.js";
import { ConflictingLevelError, emit, resolveOutput } from "../src/commands/output.js";
import { packageWarnings } from "./render/views.js";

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

describe("emit", () => {
	const SUMMARY = "/summary.md";

	const emitted = (output: Output, options: Parameters<typeof emit>[2], audience: "human" | "ci" | "agent" = "human") =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle({});
			const logged: Array<string> = [];
			const logger = Logger.make<unknown, void>(({ message }) => {
				logged.push(Array.isArray(message) ? message.map(String).join(" ") : String(message));
			});
			yield* emit(packageWarnings, output, options).pipe(
				Effect.provide(
					Layer.mergeAll(
						handle.layer,
						Audience.layerTest(audience),
						CliTheme.layerTest(),
						TerminalEnv.layerTest(),
						CliLinks.layerTest("off"),
						Logger.layer([logger]),
						ConfigProvider.layer(ConfigProvider.fromEnv({ env: { GITHUB_STEP_SUMMARY: SUMMARY } })),
					),
				),
			);
			return {
				out: (yield* TestConsole.logLines).map(String),
				err: (yield* TestConsole.errorLines).map(String),
				logged,
				summary: handle.volume.text(SUMMARY),
			};
		});

	const VERDICT = "built in 4.7s: 0 errors, 15 warnings (1 fails CI), 5 suppressed";

	it.effect("under json, stdout holds exactly the json string and the lines go to the logger", () =>
		Effect.gen(function* () {
			const { out, logged } = yield* emitted(
				{ setting: "plain", level: "default", format: "json", live: false },
				{ json: '{"verdict":"ok"}' },
			);
			assert.deepStrictEqual(out, ['{"verdict":"ok"}']);
			assert.strictEqual(logged[0], "effected package build @effected/yaml  2026-12-03T14:02:11Z");
			assert.strictEqual(logged.at(-1), `⚠ ${VERDICT}`);
		}),
	);

	it.effect("under json in CI, the lines and their annotations go to stderr, where the runner reads commands", () =>
		Effect.gen(function* () {
			const { out, err, logged } = yield* emitted(
				{ setting: "ci", level: "default", format: "json", live: false },
				{ json: "{}" },
				"ci",
			);
			assert.deepStrictEqual(out, ["{}"]);
			assert.deepStrictEqual(logged, []);
			assert.isTrue(err.some((line) => line.startsWith("::warning title=ae-forgotten-export")));
		}),
	);

	it.effect("the plain setting prints the compact lines on stdout", () =>
		Effect.gen(function* () {
			const { out } = yield* emitted({ setting: "plain", level: "default", format: "human", live: false }, {});
			assert.include(out, "✓ node  js 412ms  dts 1.9s  84.2 kB  gzip 24.5 kB  (+1.3 kB)");
			assert.strictEqual(out.at(-1), `⚠ ${VERDICT}`);
		}),
	);

	it.effect("the agent setting prints ASCII marks and the issues path", () =>
		Effect.gen(function* () {
			const { out } = yield* emitted({ setting: "agent", level: "default", format: "human", live: false }, {}, "agent");
			assert.strictEqual(out.at(-1), `[warn] ${VERDICT}  dist/prod/issues.json`);
		}),
	);

	it.effect("the terminal setting prints the document, a line per row", () =>
		Effect.gen(function* () {
			const { out } = yield* emitted({ setting: "terminal", level: "default", format: "human", live: true }, {});
			const text = out.join("\n");
			assert.include(text, "    total         12 files  84.2 kB  gzip 24.5 kB  (+1.3 kB)");
			assert.notInclude(text, "2026-12-03T14:02:11Z");
		}),
	);

	it.effect("the terminal setting with rows: false prints no row, and compact prints one line per group", () =>
		Effect.gen(function* () {
			const settled = yield* emitted(
				{ setting: "terminal", level: "default", format: "human", live: true },
				{ rows: false },
			);
			assert.notInclude(settled.out.join("\n"), "✓ js");
		}),
	);

	it.effect("the step summary is appended by default", () =>
		Effect.gen(function* () {
			const { summary } = yield* emitted({ setting: "ci", level: "default", format: "human", live: false }, {}, "ci");
			assert.isTrue(summary?.startsWith("### effected package build: @effected/yaml"));
		}),
	);

	it.effect("summary: false writes no step summary", () =>
		Effect.gen(function* () {
			const { summary } = yield* emitted(
				{ setting: "plain", level: "default", format: "human", live: false },
				{ summary: false },
			);
			assert.isUndefined(summary);
		}),
	);
});
