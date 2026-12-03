import { assert, describe, it } from "@effect/vitest";
import { ValidateReport } from "@effected/engine/schema";
import { Schema } from "effect";
import { fromValidate } from "../../../src/render/from/validate.js";

const CWD = "/repo";

const reportOf = (findings: ReadonlyArray<object>) =>
	Schema.decodeUnknownSync(ValidateReport)({
		payload: "/repo/data/payload.json",
		$ref: "https://example.com/schemas/a.json",
		source: "/repo/schemas/a.json",
		valid: findings.length === 0,
		findings,
	});

describe("fromValidate", () => {
	it("a valid payload is one verdict naming the document it conforms to", () => {
		const view = fromValidate(reportOf([]), { cwd: CWD });
		assert.strictEqual(view.command, "effected schema validate");
		assert.strictEqual(view.subject, "data/payload.json");
		assert.deepStrictEqual(view.subjectLink, { file: "/repo/data/payload.json" });
		assert.deepStrictEqual(view.groups, []);
		assert.deepStrictEqual(view.issues, []);
		assert.deepStrictEqual(view.verdict, { tone: "success", label: "valid", counts: "conforms to schemas/a.json" });
	});

	it("each finding is an error where it sits in the payload, with its keyword as the code", () => {
		const view = fromValidate(
			reportOf([
				{
					path: "/name",
					message: "must be string",
					keyword: "type",
					location: { file: "/repo/data/payload.json", line: 3, column: 11 },
				},
				{ path: "", message: "missing required property" },
			]),
			{ cwd: CWD },
		);
		assert.deepStrictEqual(view.issues, [
			{
				level: "error",
				source: "schema",
				code: "type",
				file: "data/payload.json",
				line: 3,
				column: 11,
				link: { file: "/repo/data/payload.json", line: 3, col: 11 },
				text: "/name: must be string",
			},
			{ level: "error", source: "schema", text: "(root): missing required property" },
		]);
		assert.deepStrictEqual(view.verdict, {
			tone: "error",
			label: "invalid",
			counts: "2 findings, does not conform to https://example.com/schemas/a.json",
		});
	});
});
