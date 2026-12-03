// Real-process proof that StdoutDivert is process-wide: a hook-shaped child (fixtures/hook.mts) installs it on its real
// `process`, then loads a module that prints at top level and leaves a timer that prints after the answer. Only the
// answer may reach the child's stdout. Runs the package sources under tsx through @effected/testing's SourceProcess.
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SourceProcess } from "@effected/testing";
import { Effect } from "effect";

const HOOK = join(import.meta.dirname, "fixtures", "hook.mts");

const run = (args: ReadonlyArray<string>) =>
	SourceProcess.run(HOOK, { args, env: { NO_COLOR: "1" } }).pipe(Effect.provide(NodeServices.layer));

const STRAYS = ["stray: top-level console.log", "stray: top-level process.stdout.write", "stray: late timer"];

describe("StdoutDivert in a real process", () => {
	it.effect(
		"top-level and late-timer writes reach stderr, and only the answer reaches stdout",
		() =>
			Effect.gen(function* () {
				const { stdout, stderr, exitCode } = yield* run([]);
				assert.strictEqual(exitCode, 0, stderr);
				assert.strictEqual(stdout, '{"decision":"allow"}\n');
				for (const stray of STRAYS) assert.include(stderr, stray);
			}),
		{ timeout: 30_000 },
	);

	it.effect(
		"control: without the diversion the same writes land on stdout around the answer",
		() =>
			Effect.gen(function* () {
				const { stdout, stderr, exitCode } = yield* run(["--no-divert"]);
				assert.strictEqual(exitCode, 0, stderr);
				assert.include(stdout, '{"decision":"allow"}\n');
				for (const stray of STRAYS) assert.include(stdout, stray);
			}),
		{ timeout: 30_000 },
	);
});
