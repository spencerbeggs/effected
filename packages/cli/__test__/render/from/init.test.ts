import { assert, describe, it } from "@effect/vitest";
import { ActionInitResult } from "@effected/engine/build";
import { fromInit } from "../../../src/render/from/init.js";

const CWD = "/repo/actions/router";

const resultOf = (overrides: Partial<ConstructorParameters<typeof ActionInitResult>[0]> = {}) =>
	ActionInitResult.make({
		cwd: CWD,
		written: ["effected.toml", "action.yml", "src/main.ts"],
		overwritten: ["action.yml"],
		missingDependencies: ["effect", "@effected/github-actions"],
		missingDevDependencies: ["@effected/plugin"],
		typeModule: false,
		...overrides,
	});

describe("fromInit", () => {
	it("lists each file written, linked, saying which were replaced", () => {
		const view = fromInit(resultOf(), { cwd: CWD });
		assert.strictEqual(view.command, "effected action init");
		assert.strictEqual(view.subject, "router");
		assert.lengthOf(view.groups, 1);
		assert.isUndefined(view.groups[0]?.title);
		assert.deepStrictEqual(
			view.groups[0]?.rows.map((row) => [row.name, row.state, row.cells]),
			[
				["wrote", "done", [{ text: "effected.toml", link: { file: `${CWD}/effected.toml` } }]],
				["replaced", "done", [{ text: "action.yml", link: { file: `${CWD}/action.yml` }, tone: "warning" }]],
				["wrote", "done", [{ text: "src/main.ts", link: { file: `${CWD}/src/main.ts` } }]],
			],
		);
		assert.deepStrictEqual(view.verdict, { tone: "success", label: "wrote 3 files", counts: "" });
	});

	it("what is left to do is the hints: the dependencies, the module type, then the build", () => {
		assert.deepStrictEqual(fromInit(resultOf(), { cwd: CWD }).hints, [
			"add dependencies: effect @effected/github-actions",
			"add devDependencies: @effected/plugin",
			'set "type": "module" in package.json',
			"then run: effected action build",
		]);
		assert.deepStrictEqual(
			fromInit(resultOf({ missingDependencies: [], missingDevDependencies: [], typeModule: true }), { cwd: CWD }).hints,
			["then run: effected action build"],
		);
	});
});
