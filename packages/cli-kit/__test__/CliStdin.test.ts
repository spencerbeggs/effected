// Real-process regression for the Critical finding on the non-interactive prompt path: core runs `Prompt.run` on the
// answered fallback, and on the real NodeTerminal that attaches a readline to stdin, so piped bytes vanished when a
// handler did anything before reading them. This spawns a real child with real piped stdin and the real terminal,
// running the package sources under tsx through @effected/testing's SourceProcess.
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SourceProcess } from "@effected/testing";
import { Effect } from "effect";

const STDIN_GATE = join(import.meta.dirname, "fixtures", "stdin-gate.mts");

const run = (args: ReadonlyArray<string>, stdin: string) =>
	SourceProcess.run(STDIN_GATE, { args, env: { NO_COLOR: "1" }, stdin });

describe("a non-interactive run never consumes piped stdin", () => {
	it.effect(
		"a handler that waits before reading still gets every byte, through the fallback path",
		() =>
			Effect.gen(function* () {
				const { stdout, stderr, exitCode } = yield* run(["read"], "hello world");
				assert.strictEqual(exitCode, 0, stderr);
				assert.include(stdout, "bytes=11");
			}).pipe(Effect.provide(NodeServices.layer)),
		{ timeout: 30_000 },
	);

	it.effect(
		"control: with the flag given, the same handler also gets every byte",
		() =>
			Effect.gen(function* () {
				const { stdout, stderr, exitCode } = yield* run(["read", "--profile", "x"], "hello world");
				assert.strictEqual(exitCode, 0, stderr);
				assert.include(stdout, "bytes=11");
			}).pipe(Effect.provide(NodeServices.layer)),
		{ timeout: 30_000 },
	);
});
