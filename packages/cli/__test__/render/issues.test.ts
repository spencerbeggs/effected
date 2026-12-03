import { assert, describe, it } from "@effect/vitest";
import { API_ROLLUP_THRESHOLD, layoutIssues } from "../../src/render/issues.js";
import type { Issue } from "../../src/render/RunView.js";
import { fatalApi, hyphens, packageFailed, packageWarnings, releaseTags, rolldownWarning } from "./views.js";

const apiWarnings = (count: number): ReadonlyArray<Issue> =>
	Array.from({ length: count }, (_, index) => ({
		level: "warning",
		source: "api-extractor",
		code: index % 2 === 0 ? "ae-a" : "ae-b",
		file: `src/${index}.ts`,
		text: "x",
	}));

describe("layoutIssues", () => {
	it("errors are always in lines, in order, and the first is firstError", () => {
		for (const level of ["quiet", "default", "verbose"] as const) {
			const layout = layoutIssues(packageFailed.issues, { level, rollup: true });
			assert.deepStrictEqual(layout.lines, packageFailed.issues);
			assert.strictEqual(layout.firstError, packageFailed.issues[0]);
		}
	});

	it("there is no firstError and no api block without errors or API warnings", () => {
		const layout = layoutIssues([rolldownWarning], { level: "default", rollup: true });
		assert.isUndefined(layout.firstError);
		assert.isUndefined(layout.api);
		assert.deepStrictEqual(layout.lines, [rolldownWarning]);
	});

	it("at default, more than the threshold of non-fatal API warnings roll up by code, most first", () => {
		const layout = layoutIssues(packageWarnings.issues, { level: "default", rollup: true });
		assert.deepStrictEqual(layout.lines, [rolldownWarning]);
		assert.strictEqual(layout.api?.total, 14);
		assert.deepStrictEqual(layout.api?.full, [fatalApi]);
		assert.deepStrictEqual(layout.api?.rollup, [
			{ code: "tsdoc-param-tag-missing-hyphen", count: 9, file: "src/Lexer.ts" },
			{ code: "ae-missing-release-tag", count: 4, file: "src/Emit.ts" },
		]);
		assert.strictEqual(layout.otherWarnings, 0);
	});

	it("a rolled-up code whose members are in different files has no file", () => {
		const layout = layoutIssues(apiWarnings(12), { level: "default", rollup: true });
		assert.deepStrictEqual(layout.api?.rollup, [
			{ code: "ae-a", count: 6 },
			{ code: "ae-b", count: 6 },
		]);
	});

	it("11 non-fatal API warnings roll up and 10 do not", () => {
		assert.strictEqual(API_ROLLUP_THRESHOLD, 10);
		const ten = layoutIssues([fatalApi, ...apiWarnings(10)], { level: "default", rollup: true });
		assert.strictEqual(ten.api?.full.length, 11);
		assert.deepStrictEqual(ten.api?.rollup, []);
		const eleven = layoutIssues([fatalApi, ...apiWarnings(11)], { level: "default", rollup: true });
		assert.deepStrictEqual(eleven.api?.full, [fatalApi]);
		assert.strictEqual(
			eleven.api?.rollup.reduce((sum, entry) => sum + entry.count, 0),
			11,
		);
	});

	it("at verbose every API warning is in full", () => {
		const layout = layoutIssues(packageWarnings.issues, { level: "verbose", rollup: true });
		assert.deepStrictEqual(layout.api?.full, [fatalApi, ...hyphens, ...releaseTags]);
		assert.deepStrictEqual(layout.api?.rollup, []);
	});

	it("with rollup off every API warning is in full at default", () => {
		const layout = layoutIssues(packageWarnings.issues, { level: "default", rollup: false });
		assert.strictEqual(layout.api?.full.length, 14);
		assert.deepStrictEqual(layout.api?.rollup, []);
	});

	it("at quiet, non-fatal API warnings always roll up and other warnings are only counted", () => {
		const layout = layoutIssues([rolldownWarning, fatalApi, ...apiWarnings(2)], { level: "quiet", rollup: true });
		assert.deepStrictEqual(layout.lines, []);
		assert.deepStrictEqual(layout.api?.full, [fatalApi]);
		assert.strictEqual(layout.api?.rollup.length, 2);
		assert.strictEqual(layout.otherWarnings, 1);
	});

	it("at quiet with rollup off, non-fatal API warnings are counted with the other warnings", () => {
		const layout = layoutIssues(packageWarnings.issues, { level: "quiet", rollup: false });
		assert.deepStrictEqual(layout.api?.full, [fatalApi]);
		assert.deepStrictEqual(layout.api?.rollup, []);
		assert.strictEqual(layout.otherWarnings, 14);
	});

	it("at quiet a warning that fails CI is still shown, whatever its source", () => {
		const fatal: Issue = { ...rolldownWarning, ciFatal: true };
		const layout = layoutIssues([fatal], { level: "quiet", rollup: true });
		assert.deepStrictEqual(layout.lines, [fatal]);
		assert.strictEqual(layout.otherWarnings, 0);
	});
});
