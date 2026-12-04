import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";
import { Run } from "../src/Run.js";
import { ScriptedSpawner } from "../src/ScriptedSpawner.js";

/** The command attribute of the one `Run.collect` span the run ended. */
const commandAttribute = (command: ChildProcess.Command) =>
	Effect.map(
		SpanCapture.run(Run.collect(command).pipe(Effect.provide(ScriptedSpawner.make(() => ({ exit: 0 })).layer))),
		({ spans }) => {
			const span = spans.find((candidate) => candidate.name === "effected.commands.Run.collect");
			if (span === undefined) return assert.fail("no Run.collect span");
			return span.attributes.get("effected.commands.command");
		},
	);

describe("Run spans", () => {
	it.effect("records the command name of an argv command", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* commandAttribute(ChildProcess.make("tool", ["--flag"])), "tool");
		}),
	);

	it.effect("records a fixed (shell) marker, never the command line, for a shell string", () =>
		Effect.gen(function* () {
			const line = "deploy --token hunter2 && rm -rf build";
			assert.strictEqual(yield* commandAttribute(ChildProcess.make(line, [], { shell: true })), "(shell)");
			assert.strictEqual(yield* commandAttribute(ChildProcess.make(line, [], { shell: "/bin/sh" })), "(shell)");
		}),
	);
});
