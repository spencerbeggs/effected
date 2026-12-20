import { assert, describe, it } from "@effect/vitest";
import type { ActionRunProgress } from "@effected/engine/build";
import { ActionRunResult } from "@effected/engine/build";
import { Schema } from "effect";
import { fromAction, initialAction, reduceAction } from "../../../src/render/from/action.js";
import type { Group } from "../../../src/render/RunView.js";

const CWD = "/repo/actions/router";

const entry = (name: string, size: number, gzip: number, duration: number, warnings: ReadonlyArray<string> = []) => ({
	success: true,
	stats: { entry: name, size, duration, outputPath: `dist/${name}.js`, gzip },
	...(warnings.length > 0 ? { warnings } : {}),
});

const ENTRIES = [entry("main", 412_000, 98_100, 310), entry("post", 88_300, 21_000, 120)];

// Decoded, as the engine's answer is.
const answerOf = (result: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) =>
	Schema.decodeUnknownSync(ActionRunResult)({
		verdict: "ok",
		package: "silk-router-action",
		at: "2026-12-03T14:02:11.000Z",
		wallMs: 525,
		result: {
			validation: { valid: true, errors: [], warnings: [] },
			build: { success: true, entries: ENTRIES, duration: 430 },
			persisted: true,
			// `persistedTo: undefined` leaves the key out: the schema refuses an explicit undefined.
			...("persistedTo" in result ? {} : { persistedTo: ".github/actions/local" }),
			...Object.fromEntries(Object.entries(result).filter(([, value]) => value !== undefined)),
		},
		...overrides,
	});

const BUILD = { cwd: CWD, check: false } as const;
const texts = (cells: ReadonlyArray<{ readonly text: string }>) => cells.map((cell) => cell.text);
const shape = (groups: ReadonlyArray<Group>) =>
	groups.map((group) => [
		group.id,
		group.title,
		group.rows.map((row) => [row.id, row.name, row.state, row.ms, texts(row.cells)]),
		group.total,
	]);

describe("fromAction", () => {
	it("maps validation, the entries with their total, and persist", () => {
		const view = fromAction(answerOf(), BUILD);
		assert.strictEqual(view.command, "effected action build");
		assert.strictEqual(view.subject, "silk-router-action");
		assert.strictEqual(view.timestamp, "2026-12-03T14:02:11.000Z");
		assert.deepStrictEqual(shape(view.groups), [
			["validate", undefined, [["validate", "validate", "done", undefined, ["action.yml"]]], undefined],
			[
				"action",
				"action",
				[
					["main", "main", "done", 310, ["dist/main.js", "412.0 kB", "gzip 98.1 kB"]],
					["post", "post", "done", 120, ["dist/post.js", "88.3 kB", "gzip 21.0 kB"]],
				],
				{ bytes: 500_300, gzip: 119_100 },
			],
			["persist", undefined, [["persist", "persist", "done", undefined, [".github/actions/local"]]], undefined],
		]);
		assert.deepStrictEqual(view.groups[1]?.rows[0]?.cells[0]?.link, { file: `${CWD}/dist/main.js` });
		assert.deepStrictEqual(view.verdict, {
			tone: "success",
			label: "built 2 entries",
			wallMs: 525,
			counts: "0 errors, 0 warnings",
		});
	});

	it("the delta is summed over the entries the last build had, and left out when it is zero or there is none", () => {
		const delta = (previous?: ReadonlyArray<object>) =>
			fromAction(answerOf({}, previous !== undefined ? { previous } : {}), BUILD).groups[1]?.total?.deltaBytes;
		assert.strictEqual(delta([{ group: "main", bytes: 414_000, gzip: 1 }]), -2000);
		assert.strictEqual(
			delta([
				{ group: "main", bytes: 414_000, gzip: 1 },
				{ group: "post", bytes: 88_000, gzip: 1 },
				{ group: "gone", bytes: 5, gzip: 1 },
			]),
			-1700,
		);
		assert.isUndefined(delta([{ group: "main", bytes: 412_000, gzip: 1 }]));
		assert.isUndefined(delta([{ group: "gone", bytes: 5, gzip: 1 }]));
		assert.isUndefined(delta());
	});

	it("a failed entry is a failed row with its first error line, and there is no total and no persist row", () => {
		const view = fromAction(
			answerOf(
				{
					build: {
						success: false,
						duration: 10,
						entries: [
							ENTRIES[0],
							{ success: false, entry: "post", error: "post does not load: TypeError: broken\n    at x (y.js:1)" },
						],
					},
					persisted: false,
					persistedTo: undefined,
				},
				{ verdict: "failed" },
			),
			BUILD,
		);
		const action = view.groups[1];
		assert.deepStrictEqual(
			action?.rows.map((row) => [row.name, row.state, row.reason]),
			[
				["main", "done", undefined],
				["post", "failed", "post does not load: TypeError: broken"],
			],
		);
		assert.isUndefined(action?.total);
		assert.deepStrictEqual(
			view.groups.map((group) => group.id),
			["validate", "action"],
		);
		assert.deepStrictEqual(view.issues, [
			{ level: "error", source: "action", text: "post does not load: TypeError: broken" },
		]);
		assert.deepStrictEqual(
			[view.verdict.tone, view.verdict.label, view.verdict.counts],
			["error", "failed", "1 error, 0 warnings"],
		);
	});

	it("validation findings and bundler warnings are issues, and the validate row counts them", () => {
		const view = fromAction(
			answerOf({
				validation: {
					valid: true,
					errors: [],
					// Validation names a file where it is on disk; the report shows it under the package.
					warnings: [{ code: "ACTION_YML_MISSING", message: "action.yml not found", file: `${CWD}/action.yml` }],
				},
				build: { success: true, duration: 1, entries: [entry("main", 10, 5, 1, ["  Use of eval\nin src/main.ts"])] },
			}),
			BUILD,
		);
		assert.deepStrictEqual(view.groups[0]?.rows[0]?.cells, [
			{ text: "action.yml" },
			{ text: "1 warning", tone: "warning" },
		]);
		assert.deepStrictEqual(view.issues, [
			{
				level: "warning",
				source: "action",
				code: "ACTION_YML_MISSING",
				text: "action.yml not found",
				file: "action.yml",
				link: { file: `${CWD}/action.yml` },
			},
			{ level: "warning", source: "rolldown", text: "Use of eval" },
		]);
		assert.deepStrictEqual([view.verdict.tone, view.verdict.counts], ["warning", "0 errors, 2 warnings"]);
	});

	it("an allowed warning stays an issue and says why it is allowed", () => {
		const view = fromAction(
			answerOf({
				validation: {
					valid: true,
					errors: [],
					warnings: [
						{ code: "BUNDLE_CONTROL_BYTES", message: "holds 1 raw control byte", allowed: "waiting on a fix" },
						{ code: "MAX_BUNDLE_SIZE_EXCEEDED", message: "past the limit" },
					],
				},
			}),
			BUILD,
		);
		assert.deepStrictEqual(
			view.issues.map((issue) => [issue.level, issue.code, issue.text]),
			[
				["warning", "BUNDLE_CONTROL_BYTES", "holds 1 raw control byte (allowed: waiting on a fix)"],
				["warning", "MAX_BUNDLE_SIZE_EXCEEDED", "past the limit"],
			],
		);
		assert.strictEqual(view.verdict.counts, "0 errors, 2 warnings");
	});

	it("a validation error fails the validate row, and nothing was built", () => {
		const view = fromAction(
			answerOf(
				{
					validation: { valid: false, errors: [{ code: "ACTION_YML_SYNTAX_ERROR", message: "bad" }], warnings: [] },
					build: { success: false, entries: [], duration: 0 },
					persisted: false,
					persistedTo: undefined,
				},
				{ verdict: "failed" },
			),
			BUILD,
		);
		assert.deepStrictEqual(shape(view.groups), [
			["validate", undefined, [["validate", "validate", "failed", undefined, ["action.yml", "1 error"]]], undefined],
		]);
		assert.strictEqual(view.verdict.label, "failed");
	});

	it("the answer's own validated wins over the option", () => {
		const view = fromAction(answerOf({ validated: false }), BUILD);
		assert.strictEqual(view.groups[0]?.id, "action");
	});

	it("each entry's load check sums into one import check row after the entries", () => {
		const checked = (outcomes: ReadonlyArray<string>) =>
			fromAction(
				answerOf({
					build: {
						success: true,
						entries: outcomes.map((importCheck, index) => ({
							...entry(`e${index}`, 10, 5, 1),
							importCheck,
						})),
						duration: 1,
					},
				}),
				BUILD,
			).groups.find((group) => group.id === "import check")?.rows[0];
		const row = checked(["passed", "passed", "incomplete", "skipped"]);
		assert.deepStrictEqual(
			[row?.state, texts(row?.cells ?? [])],
			["done", ["2 entries load", "1 stopped at a missing external", "1 skipped"]],
		);
		assert.deepStrictEqual(
			[checked(["skipped", "skipped"])?.state, texts(checked(["skipped"])?.cells ?? [])],
			["skipped", ["off"]],
		);
		const ids = fromAction(
			answerOf({ build: { success: true, entries: [{ ...ENTRIES[0], importCheck: "passed" }], duration: 1 } }),
			BUILD,
		).groups.map((group) => group.id);
		assert.deepStrictEqual(ids, ["validate", "action", "import check", "persist"]);
		assert.isUndefined(
			fromAction(answerOf(), BUILD).groups.find((group) => group.id === "import check"),
			"an answer with no outcome has no row",
		);
	});

	it("the verbose blocks are the resolved config and the files written", () => {
		const view = fromAction(
			answerOf({
				strict: true,
				config: { build: { externals: ["sharp"] } },
				files: ["dist/main.js", "dist/package.json"],
			}),
			BUILD,
		);
		assert.deepStrictEqual(
			view.blocks.map((block) => [block.title, block.rows.map(texts)]),
			[
				[
					"config",
					[
						["minify", "true"],
						["sourceMap", "false"],
						["importCheck", "true"],
						["strict", "true"],
						["externals", "sharp"],
					],
				],
				["files", [["dist/main.js"], ["dist/package.json"]]],
			],
		);
		assert.deepStrictEqual(view.blocks[1]?.rows[0]?.[0]?.link, { file: `${CWD}/dist/main.js` });
		assert.deepStrictEqual(fromAction(answerOf(), BUILD).blocks, [], "an answer without them draws no block");
	});

	it("validation that was skipped has no row", () => {
		const view = fromAction(answerOf(), { ...BUILD, validate: false });
		assert.strictEqual(view.groups[0]?.id, "action");
	});

	it("drift fills the check block and the hint, and the outputs are not linked: a check builds into staging", () => {
		const drift = [
			{ target: "dist", kind: "changed", path: "main.js" },
			{ target: "persisted", kind: "missing", path: "dist/main.js" },
		];
		const view = fromAction(answerOf({ persisted: false, persistedTo: undefined, drift }, { verdict: "failed" }), {
			cwd: CWD,
			check: true,
		});
		assert.strictEqual(view.command, "effected action build --check");
		assert.deepStrictEqual(
			view.check?.drift.map((entry) => ({ ...entry })),
			drift,
		);
		assert.deepStrictEqual(view.hints, ["rebuild and commit: effected action build"]);
		assert.deepStrictEqual(shape(view.groups).at(-1), [
			"check",
			undefined,
			[["check", "check", "failed", undefined, ["2 files differ"]]],
			undefined,
		]);
		assert.isUndefined(view.groups[1]?.rows[0]?.cells[0]?.link);
		assert.deepStrictEqual(
			[view.verdict.tone, view.verdict.label, view.verdict.counts],
			["error", "check failed", "2 files differ from the committed build"],
		);
	});

	it("a check with no drift passes, with the match on its row and no check block", () => {
		const view = fromAction(answerOf({ persisted: false, persistedTo: undefined, drift: [] }), {
			cwd: CWD,
			check: true,
		});
		assert.isUndefined(view.check);
		assert.deepStrictEqual(view.hints, []);
		assert.deepStrictEqual(texts(view.groups.at(-1)?.rows[0]?.cells ?? []), ["matches the committed build"]);
		assert.deepStrictEqual(
			[view.verdict.tone, view.verdict.label, view.verdict.counts],
			["success", "check passed", ""],
		);
	});

	it("an answer with no package name is named for its directory", () => {
		const { package: _name, ...rest } = Schema.encodeSync(ActionRunResult)(answerOf());
		const view = fromAction(Schema.decodeUnknownSync(ActionRunResult)(rest), BUILD);
		assert.strictEqual(view.subject, "router");
	});
});

describe("reduceAction", () => {
	const events: ReadonlyArray<ActionRunProgress> = [
		{ _tag: "Planned", steps: ["validate", "persist"] },
		{ _tag: "StepStarted", step: "validate" },
		{ _tag: "StepDone", step: "validate", ok: true },
		{ _tag: "Entries", entries: ["main", "post"] },
		{ _tag: "EntryStarted", entry: "main" },
		{ _tag: "EntryStarted", entry: "post" },
		{ _tag: "EntryDone", entry: "post", ms: 120, bytes: 88_300, gzip: 21_000, ok: true },
		{ _tag: "EntryDone", entry: "main", ms: 310, bytes: 412_000, gzip: 98_100, ok: true },
		{ _tag: "StepStarted", step: "persist" },
		{ _tag: "StepDone", step: "persist", ok: true, detail: ".github/actions/local" },
		{ _tag: "Done", verdict: "ok" },
	];
	const fold = (list: ReadonlyArray<ActionRunProgress>, check = false) =>
		list.reduce(reduceAction, initialAction("silk-router-action", check));

	it("Planned and Entries create every row as pending, and a start sets one running", () => {
		const view = fold(events.slice(0, 5));
		assert.deepStrictEqual(
			view.groups.map((group) => [group.id, group.rows.map((row) => `${row.name} ${row.state}`)]),
			[
				["validate", ["validate done"]],
				["action", ["main running", "post pending"]],
				["persist", ["persist pending"]],
			],
		);
	});

	it("folding a whole build yields the rows and totals fromAction builds", () => {
		assert.deepStrictEqual(shape(fold(events).groups), shape(fromAction(answerOf(), BUILD).groups));
	});

	it("a failed entry is a failed row, and the group loses its total", () => {
		const view = fold([
			...events.slice(0, 7),
			{ _tag: "EntryDone", entry: "main", ms: 5, bytes: 0, gzip: 0, ok: false },
		]);
		assert.deepStrictEqual(
			view.groups[1]?.rows.map((row) => [row.name, row.state, texts(row.cells)]),
			[
				["main", "failed", []],
				["post", "done", ["dist/post.js", "88.3 kB", "gzip 21.0 kB"]],
			],
		);
		assert.isUndefined(view.groups[1]?.total);
	});

	it("Entries naming checked entries adds a pending import check row, which entry outcomes move on", () => {
		const planned = fold([
			{ _tag: "Planned", steps: ["validate", "persist"] },
			{ _tag: "Entries", entries: ["main", "post"], importChecked: ["main", "post"] },
		]);
		assert.deepStrictEqual(
			planned.groups.map((group) => group.id),
			["validate", "action", "import check", "persist"],
		);
		const state = (list: ReadonlyArray<ActionRunProgress>) =>
			fold(list).groups.find((group) => group.id === "import check")?.rows[0]?.state;
		const start: ReadonlyArray<ActionRunProgress> = [
			{ _tag: "Planned", steps: ["persist"] },
			{ _tag: "Entries", entries: ["main", "post"], importChecked: ["main", "post"] },
		];
		const done = (entryName: string, importCheck: "passed" | "failed"): ActionRunProgress => ({
			_tag: "EntryDone",
			entry: entryName,
			ms: 1,
			bytes: 1,
			gzip: 1,
			ok: importCheck === "passed",
			importCheck,
		});
		assert.strictEqual(state(start), "pending");
		assert.strictEqual(state([...start, done("main", "passed")]), "running");
		assert.strictEqual(state([...start, done("main", "failed"), done("post", "passed")]), "failed");
		assert.isUndefined(
			fold([
				{ _tag: "Planned", steps: [] },
				{ _tag: "Entries", entries: ["main"], importChecked: [] },
			]).groups.find((group) => group.id === "import check"),
		);
	});

	it("a check plans a check row in place of persist, which a pass fills in", () => {
		const view = fold(
			[
				{ _tag: "Planned", steps: ["validate", "check"] },
				{ _tag: "StepStarted", step: "check" },
				{ _tag: "StepDone", step: "check", ok: true },
			],
			true,
		);
		assert.strictEqual(view.command, "effected action build --check");
		assert.deepStrictEqual(
			view.groups.map((group) => group.id),
			["validate", "action", "check"],
		);
		assert.deepStrictEqual(texts(view.groups[2]?.rows[0]?.cells ?? []), ["matches the committed build"]);
	});

	it("an event for an entry or a step that was never planned leaves the view unchanged", () => {
		const before = fold([
			{ _tag: "Planned", steps: [] },
			{ _tag: "Entries", entries: ["main"] },
		]);
		assert.strictEqual(reduceAction(before, { _tag: "EntryStarted", entry: "nope" }), before);
		assert.strictEqual(
			reduceAction(before, { _tag: "EntryDone", entry: "nope", ms: 1, bytes: 1, gzip: 1, ok: true }),
			before,
		);
		assert.strictEqual(reduceAction(before, { _tag: "StepStarted", step: "persist" }), before);
		assert.strictEqual(reduceAction(before, { _tag: "StepDone", step: "validate", ok: true }), before);
		assert.strictEqual(reduceAction(before, { _tag: "Done", verdict: "ok" }), before);
	});
});
