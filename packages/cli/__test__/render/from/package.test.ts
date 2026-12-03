import { assert, describe, it } from "@effect/vitest";
import type { BuildProgress } from "@effected/engine/build";
import { BuildRunResult } from "@effected/engine/build";
import { Option, Schema } from "effect";
import { apiCodeUrl, fromPackage, initialPackage, reducePackage } from "../../../src/render/from/package.js";

const CWD = "/repo/packages/yaml";

const file = (path: string, bytes: number, gzip: number) => ({ path, bytes, gzip });

const group = (passes: ReadonlyArray<object> = PASSES) => ({
	id: "node",
	entries: ["."],
	passes,
	warnings: [],
	errors: [],
	suppressed: [],
	timings: { totalMs: 0 },
});

const PASSES = [
	{ id: "js", ms: 412, files: [file("index.js", 40_000, 12_000), file("chunk.js", 21_000, 6_400)] },
	{ id: "dts", ms: 1900, files: [file("index.d.ts", 23_200, 6_100)] },
];

// Decoded, as the engine's result is: the report and its passes are schema classes.
const resultOf = (overrides: Record<string, unknown> = {}, issues: Record<string, unknown> = {}) =>
	Schema.decodeUnknownSync(BuildRunResult)({
		package: "@effected/yaml",
		verdict: "ok",
		issues: {
			generatedAt: "2026-12-03T14:02:11.000Z",
			package: "@effected/yaml",
			target: "prod",
			buildOk: true,
			warnings: [],
			errors: [],
			suppressed: [],
			...issues,
		},
		report: { package: "@effected/yaml", targetGroups: [group()] },
		config: { sources: {} },
		// `wallMs: undefined` leaves the key out: the schema refuses an explicit undefined.
		...("wallMs" in overrides ? {} : { wallMs: 4700 }),
		...Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined)),
	});

const texts = (cells: ReadonlyArray<{ readonly text: string }>) => cells.map((cell) => cell.text);

describe("fromPackage", () => {
	it("maps groups, passes and totals", () => {
		const view = fromPackage(resultOf(), { cwd: CWD });
		assert.strictEqual(view.command, "effected package build");
		assert.strictEqual(view.subject, "@effected/yaml");
		assert.strictEqual(view.timestamp, "2026-12-03T14:02:11.000Z");
		const [node] = view.groups;
		assert.strictEqual(node?.title, "node");
		assert.deepStrictEqual(
			node?.rows.map((row) => [row.id, row.name, row.state, row.ms, texts(row.cells)]),
			[
				["node/js", "js", "done", 412, ["2 files", "61.0 kB", "gzip 18.4 kB"]],
				["node/dts", "dts", "done", 1900, ["1 file", "23.2 kB", "gzip 6.1 kB"]],
			],
		);
		assert.deepStrictEqual(node?.total, { files: 3, bytes: 84_200, gzip: 24_500 });
		assert.deepStrictEqual(view.verdict, {
			tone: "success",
			label: "built",
			wallMs: 4700,
			counts: "0 errors, 0 warnings, 0 suppressed",
			issuesPath: "dist/prod/issues.json",
		});
	});

	it("a previous size gives a delta, an equal size gives none, no previous gives none", () => {
		const delta = (previous?: ReadonlyArray<object>) =>
			fromPackage(resultOf(previous !== undefined ? { previous } : {}), { cwd: CWD }).groups[0]?.total?.deltaBytes;
		assert.strictEqual(delta([{ group: "node", bytes: 82_900, gzip: 1 }]), 1300);
		assert.isUndefined(delta([{ group: "node", bytes: 84_200, gzip: 1 }]));
		assert.isUndefined(delta([{ group: "other", bytes: 1, gzip: 1 }]));
		assert.isUndefined(delta());
	});

	it("meta is a top-level row outside the total", () => {
		const view = fromPackage(
			resultOf({
				report: {
					package: "@effected/yaml",
					targetGroups: [group()],
					meta: { id: "meta", ms: 2300, files: [{ path: "node/meta/a.json", bytes: 900 }] },
				},
			}),
			{ cwd: CWD },
		);
		const meta = view.groups[1];
		assert.isUndefined(meta?.title);
		assert.deepStrictEqual(
			meta?.rows.map((row) => [row.id, row.name, row.state, row.ms, texts(row.cells)]),
			[["meta", "meta", "done", 2300, ["1 file"]]],
		);
		assert.strictEqual(view.groups[0]?.total?.bytes, 84_200);
	});

	it("a failed pass is a failed row with no sizes, and its group has no total", () => {
		const view = fromPackage(
			resultOf({
				verdict: "failed",
				report: {
					package: "@effected/yaml",
					targetGroups: [group([PASSES[0] as object, { id: "dts", ms: 800, files: [], ok: false }])],
				},
			}),
			{ cwd: CWD },
		);
		const dts = view.groups[0]?.rows[1];
		assert.strictEqual(dts?.state, "failed");
		assert.deepStrictEqual(dts?.cells, []);
		assert.isUndefined(view.groups[0]?.total);
	});

	it("maps the diagnostics, with a path under the package shown relative and linked where it is", () => {
		const view = fromPackage(
			resultOf(
				{ verdict: "failed" },
				{
					buildOk: false,
					failure: { name: "Error", message: "tsdown exited" },
					errors: [{ source: "tsdown", level: "error", text: "bad", file: `${CWD}/src/a.ts`, line: 3, column: 7 }],
					warnings: [
						{
							source: "api-extractor",
							level: "warn",
							code: "ae-forgotten-export",
							text: "x",
							file: "src/b.ts",
							ciFatal: true,
						},
						{ source: "api-extractor", level: "warn", code: "tsdoc-undefined-tag", text: "y", file: "/elsewhere/c.ts" },
					],
					suppressed: [{ source: "api-extractor", level: "warn", text: "hidden" }],
				},
			),
			{ cwd: CWD },
		);
		assert.deepStrictEqual(view.issues[0], {
			level: "error",
			source: "tsdown",
			text: "bad",
			file: "src/a.ts",
			line: 3,
			column: 7,
			link: { file: `${CWD}/src/a.ts`, line: 3, col: 7 },
		});
		assert.deepStrictEqual(view.issues[1], {
			level: "warning",
			source: "api-extractor",
			code: "ae-forgotten-export",
			codeUrl: "https://api-extractor.com/pages/messages/ae-forgotten-export/",
			text: "x",
			file: "src/b.ts",
			link: { file: `${CWD}/src/b.ts` },
			ciFatal: true,
		});
		assert.strictEqual(view.issues[2]?.file, "/elsewhere/c.ts");
		assert.isUndefined(view.issues[2]?.codeUrl);
		assert.strictEqual(view.suppressed.length, 1);
		assert.strictEqual(view.failure, "tsdown exited");
		assert.deepStrictEqual(
			[view.verdict.tone, view.verdict.label, view.verdict.counts],
			["error", "failed", "1 error, 2 warnings (1 fails CI), 1 suppressed"],
		);
	});

	it("a build with warnings and no error has the warning tone", () => {
		const view = fromPackage(resultOf({}, { warnings: [{ source: "tsdown", level: "warn", text: "w" }] }), {
			cwd: CWD,
		});
		assert.deepStrictEqual([view.verdict.tone, view.verdict.counts], ["warning", "0 errors, 1 warning, 0 suppressed"]);
	});

	it("the config block names the sources and lists, and a files block per group links each file", () => {
		const view = fromPackage(
			resultOf({
				config: {
					sources: { package: `${CWD}/effected.toml` },
					formats: ["esm", "cjs"],
					bundled: [],
					external: ["effect"],
				},
			}),
			{ cwd: CWD },
		);
		const [config, files] = view.blocks;
		assert.deepStrictEqual(config?.rows.map(texts), [
			["package", "effected.toml"],
			["formats", "esm, cjs"],
			["external", "effect"],
		]);
		assert.strictEqual(files?.title, "node files");
		assert.isTrue(files?.ci, "a CI log lists the files at the default level");
		assert.isUndefined(config?.ci);
		assert.deepStrictEqual(texts(files?.rows[0] ?? []), ["js", "index.js", "40.0 kB", "gzip 12.0 kB"]);
		assert.deepStrictEqual(files?.rows[0]?.[1]?.link, { file: `${CWD}/dist/prod/node/pkg/index.js` });
	});

	it("a crash that recorded no group has no group and still a verdict", () => {
		const view = fromPackage(
			resultOf(
				{ verdict: "failed", report: { package: "@effected/yaml", targetGroups: [] }, wallMs: undefined },
				{ buildOk: false, failure: { name: "Error", message: "boom" } },
			),
			{ cwd: CWD },
		);
		assert.deepStrictEqual(view.groups, []);
		assert.deepStrictEqual([view.verdict.label, view.verdict.wallMs], ["failed", undefined]);
	});
});

describe("reducePackage", () => {
	const events: ReadonlyArray<BuildProgress> = [
		{ _tag: "Planned", groups: [{ id: "node", passes: ["js", "dts"] }], meta: true },
		{ _tag: "PassStarted", group: "node", pass: "js" },
		{ _tag: "PassStarted", group: "node", pass: "dts" },
		{ _tag: "PassDone", group: "node", pass: "js", ms: 412, files: 2, bytes: 61_000, gzip: 18_400, ok: true },
		{ _tag: "PassDone", group: "node", pass: "dts", ms: 1900, files: 1, bytes: 23_200, gzip: 6100, ok: true },
		{ _tag: "PassStarted", group: "", pass: "meta" },
		{ _tag: "PassDone", group: "", pass: "meta", ms: 2300, files: 1, bytes: 900, gzip: 0, ok: true },
	];
	const fold = (list: ReadonlyArray<BuildProgress>) => list.reduce(reducePackage, initialPackage("yaml"));

	it("Planned creates every row as pending, and PassStarted sets one running", () => {
		const view = fold(events.slice(0, 2));
		assert.deepStrictEqual(
			view.groups.map((entry) => [entry.id, entry.title, entry.rows.map((row) => `${row.name} ${row.state}`)]),
			[
				["node", "node", ["js running", "dts pending"]],
				["meta", undefined, ["meta pending"]],
			],
		);
	});

	it("folding Planned, PassStarted and PassDone for every pass yields the same groups fromPackage builds", () => {
		const settled = fromPackage(
			resultOf({
				report: {
					package: "@effected/yaml",
					targetGroups: [group()],
					meta: { id: "meta", ms: 2300, files: [{ path: "node/meta/a.json", bytes: 900 }] },
				},
			}),
			{ cwd: CWD },
		);
		assert.deepStrictEqual(fold(events).groups, settled.groups);
	});

	it("a PassDone that failed is a failed row, and the group loses its total", () => {
		const view = fold([
			...events.slice(0, 4),
			{ _tag: "PassDone", group: "node", pass: "dts", ms: 800, files: 0, bytes: 0, gzip: 0, ok: false },
		]);
		assert.strictEqual(view.groups[0]?.rows[1]?.state, "failed");
		assert.isUndefined(view.groups[0]?.total);
	});

	it("a PassDone for an unknown pass or group leaves the view unchanged", () => {
		const before = fold(events.slice(0, 1));
		for (const [groupId, pass] of [
			["node", "exe"],
			["other", "js"],
		] as const) {
			const done: BuildProgress = {
				_tag: "PassDone",
				group: groupId,
				pass,
				ms: 1,
				files: 1,
				bytes: 1,
				gzip: 1,
				ok: true,
			};
			assert.strictEqual(reducePackage(before, done), before);
			assert.strictEqual(reducePackage(before, { _tag: "PassStarted", group: groupId, pass }), before);
		}
	});

	it("Started names the package, Waiting adds the lock notice and Done changes nothing", () => {
		const started = reducePackage(initialPackage("yaml"), {
			_tag: "Started",
			package: "@effected/yaml",
			config: {} as never,
		});
		assert.strictEqual(started.subject, "@effected/yaml");
		const waiting = reducePackage(started, {
			_tag: "Waiting",
			lockPath: "/repo/.cache/effected/locks/a.lock",
			holder: Option.some({ pid: 300, cwd: "/repo/packages/a", startedAt: "2026-12-03T14:00:00.000Z" }),
		});
		assert.deepStrictEqual(waiting.notices, [
			"waiting for another build of this package: process 300, building /repo/packages/a since 2026-12-03T14:00:00.000Z (/repo/.cache/effected/locks/a.lock)",
		]);
		assert.strictEqual(reducePackage(waiting, { _tag: "Done", issues: {} as never }), waiting);
	});
});

describe("apiCodeUrl", () => {
	it("maps an ae- code to its page and nothing else", () => {
		assert.strictEqual(
			apiCodeUrl("ae-forgotten-export"),
			"https://api-extractor.com/pages/messages/ae-forgotten-export/",
		);
		assert.isUndefined(apiCodeUrl("tsdoc-param-tag-missing-hyphen"));
		assert.isUndefined(apiCodeUrl("MIXED_EXPORTS"));
		assert.isUndefined(apiCodeUrl("ae-../../evil"));
	});
});
