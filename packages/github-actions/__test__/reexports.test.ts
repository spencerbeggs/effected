import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { assert, describe, it } from "@effect/vitest";
import * as Neutralizer from "@effected/github-commands/CommandNeutralizer";
import * as Command from "@effected/github-commands/WorkflowCommand";
import { CommandNeutralizer, WorkflowCommand } from "../src/index.js";

describe("re-exports from @effected/github-commands", () => {
	it("are the same values, not copies", () => {
		assert.strictEqual(CommandNeutralizer, Neutralizer);
		assert.strictEqual(WorkflowCommand, Command);
	});

	it("cost nothing to an action that does not use them: the owner declares itself side-effect free", () => {
		// What lets a bundler drop an unreferenced re-export. The package is pure and imports nothing, so with this flag
		// an action importing `Action` alone carries `CommandNeutralizer` only because `ActionLogger` already uses it.
		const require = createRequire(import.meta.url);
		const manifest = JSON.parse(readFileSync(require.resolve("@effected/github-commands/package.json"), "utf8")) as {
			sideEffects?: unknown;
		};
		assert.strictEqual(manifest.sideEffects, false);
	});
});
