import { assert, describe, it } from "@effect/vitest";
import * as CommandNeutralizer from "../src/CommandNeutralizer.js";
import * as Root from "../src/index.js";
import * as WorkflowCommand from "../src/WorkflowCommand.js";

const keys = (value: object): ReadonlyArray<string> => Object.keys(value).sort();

describe("the public surface", () => {
	it("publishes one namespace per module", () => {
		assert.deepStrictEqual(keys(Root), ["CommandNeutralizer", "WorkflowCommand"]);
		assert.strictEqual(Root.CommandNeutralizer, CommandNeutralizer);
		assert.strictEqual(Root.WorkflowCommand, WorkflowCommand);
	});

	it("CommandNeutralizer", () => {
		assert.deepStrictEqual(keys(CommandNeutralizer), ["lines", "quote", "text"]);
	});

	it("WorkflowCommand", () => {
		assert.deepStrictEqual(keys(WorkflowCommand), [
			"GROUP_DEPTH_KEY",
			"addMask",
			"debug",
			"endGroup",
			"error",
			"group",
			"notice",
			"render",
			"warning",
		]);
	});
});
