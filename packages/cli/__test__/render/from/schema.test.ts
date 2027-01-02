// The schema mapper. The outcome wording these tests pin was the engine's `Report.human` before the CLI took it.
import { assert, describe, it } from "@effect/vitest";
import type { SchemaProgress } from "@effected/engine/schema";
import { CatalogReport, DocumentLineDiff, RunOverride, RunReport, SchemaReport } from "@effected/engine/schema";
import * as DocumentDiff from "@effected/schemastore/DocumentDiff";
import * as DriftPolicy from "@effected/schemastore/DriftPolicy";
import * as SchemaPipeline from "@effected/schemastore/SchemaPipeline";
import type * as SchemaVersioning from "@effected/schemastore/SchemaVersioning";
import { fromSchemaRun, initialSchema, reduceSchema } from "../../../src/render/from/schema.js";
import type { RunView } from "../../../src/render/RunView.js";

const CWD = "/repo";
const STARTED = "2026-12-03T14:02:11.000Z";
const version = (label: string): SchemaVersioning.SchemaVersion => label as SchemaVersioning.SchemaVersion;

const schema = (name: string, overrides: Partial<ConstructorParameters<typeof SchemaReport>[0]> = {}) =>
	SchemaReport.make({
		$id: `https://example.com/schemas/${name}.json`,
		path: `schemas/${name}.json`,
		name,
		change: "none",
		verdict: "write",
		rules: DriftPolicy.presets.semantic,
		action: "write",
		outcome: "unchanged",
		findings: [],
		frozen: [],
		...overrides,
	});

const diff = DocumentLineDiff.make({
	unified: "",
	hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: "add", text: "x" }] }],
});

const written = schema("okfit", { version: version("1.2"), change: "created", outcome: "written", diff });
const unchanged = schema("plain");
const wouldWrite = schema("stale", { change: "annotations", outcome: "would-write" });
const drift = schema("drifted", {
	version: version("1.2"),
	change: "contract",
	verdict: "drift",
	action: "bump",
	outcome: "drift",
	nextVersion: version("1.3"),
	rules: DriftPolicy.presets.strict,
});
const held = schema("held", { outcome: "held" });
const gateFailed = schema("broken", {
	outcome: "gate-failed",
	findings: [
		SchemaPipeline.PipelineFinding.make({
			source: "lint",
			severity: "warning",
			check: "UnresolvedRef",
			path: "#/properties/x",
			message: "ref not found",
		}),
		SchemaPipeline.PipelineFinding.make({
			source: "validator",
			severity: "advisory",
			path: "#/properties/y",
			message: "odd",
		}),
	],
});

const report = (overrides: Partial<ConstructorParameters<typeof RunReport>[0]> = {}) =>
	RunReport.make({
		mode: "build",
		configPath: "/repo/lib/schemastore.config.ts",
		onDrift: "error",
		schemas: [written, unchanged],
		drifted: false,
		gateFailed: false,
		wrote: true,
		...overrides,
	});

const view = (
	run: RunReport,
	verdict: "ok" | "gate-failed" | "drift" | "catalog-blocked" | "stale" = "ok",
	wallMs: number | null = 210,
): RunView =>
	fromSchemaRun({ report: run, verdict, ...(wallMs !== null ? { wallMs } : {}) }, { cwd: CWD, startedAt: STARTED });

const texts = (cells: ReadonlyArray<{ readonly text: string }>) => cells.map((cell) => cell.text);
const rowsOf = (run: RunView, id = "schemas") =>
	run.groups.find((group) => group.id === id)?.rows.map((row) => [row.name, row.state, texts(row.cells), row.reason]);

describe("fromSchemaRun", () => {
	it("names the command for the mode, and the config relative to the working directory, linked", () => {
		const built = view(report());
		assert.strictEqual(built.command, "effected schema build");
		assert.strictEqual(built.subject, "lib/schemastore.config.ts");
		assert.deepStrictEqual(built.subjectLink, { file: "/repo/lib/schemastore.config.ts" });
		assert.strictEqual(built.timestamp, STARTED);
		assert.strictEqual(view(report({ mode: "check" })).command, "effected schema check");
	});

	it("maps each outcome to its label, state and tone", () => {
		const run = view(
			report({ schemas: [written, unchanged, wouldWrite, drift, held, gateFailed], drifted: true, gateFailed: true }),
			"gate-failed",
		);
		assert.deepStrictEqual(rowsOf(run), [
			["okfit", "done", ["1.2", "created", "written", "schemas/okfit.json"], undefined],
			["plain", "unchanged", ["", "none", "unchanged", "schemas/plain.json"], undefined],
			["stale", "failed", ["", "annotations", "would write", "schemas/stale.json"], undefined],
			["drifted", "failed", ["1.2", "contract", "drift", "schemas/drifted.json"], "needs a version bump, suggest 1.3"],
			["held", "pending", ["", "none", "held", "schemas/held.json"], undefined],
			["broken", "failed", ["", "none", "gate failed", "schemas/broken.json"], "1 blocking finding"],
		]);
		const schemas = run.groups[0];
		assert.deepStrictEqual(
			schemas?.rows.map((row) => row.cells[2]?.tone),
			["success", "muted", "warning", "error", "muted", "error"],
		);
		assert.deepStrictEqual(schemas?.list, { skippedNoun: "unchanged" });
		assert.deepStrictEqual(schemas?.rows[0]?.cells[3]?.link, { file: "/repo/schemas/okfit.json" });
	});

	it("a drift refused by its rules says so", () => {
		const run = view(
			report({ schemas: [schema("r", { verdict: "drift", action: "refuse", outcome: "drift", change: "contract" })] }),
			"drift",
		);
		assert.strictEqual(run.groups[0]?.rows[0]?.reason, "refused by its rules");
	});

	it("a drift is an error with the schema's path, and the hint names the way out", () => {
		const run = view(report({ mode: "check", schemas: [drift, held], drifted: true, wrote: false }), "drift");
		assert.deepStrictEqual(run.issues, [
			{
				level: "error",
				source: "schema",
				file: "schemas/drifted.json",
				link: { file: "/repo/schemas/drifted.json" },
				text: "drifted: contract change at 1.2, needs a version bump, suggest 1.3",
			},
		]);
		assert.deepStrictEqual(run.hints, ["bump the version, or pass --allow=contract"]);
		assert.deepStrictEqual(
			[run.verdict.tone, run.verdict.label, run.verdict.counts],
			["error", "drift", "1 drift, 1 held"],
		);
	});

	it("a drift let through by --on-drift=warn is a warning, whether written or found by a check", () => {
		const warned = schema("w", { change: "contract", verdict: "drift", action: "bump", outcome: "written" });
		const built = view(report({ onDrift: "warn", schemas: [warned], drifted: true }));
		assert.deepStrictEqual(texts(built.issues), ["w: contract drift written under --on-drift=warn"]);
		assert.strictEqual(built.issues[0]?.level, "warning");
		assert.deepStrictEqual([built.verdict.tone, built.verdict.label], ["warning", "built 1 schema"]);
		const checked = view(
			report({
				mode: "check",
				onDrift: "warn",
				schemas: [SchemaReport.make({ ...warned, outcome: "would-write" })],
				drifted: true,
			}),
			"stale",
		);
		assert.deepStrictEqual(
			checked.issues.map((issue) => [issue.level, issue.text]),
			[["warning", "w: contract drift would write under --on-drift=warn"]],
		);
		assert.deepStrictEqual(checked.hints, ["run: effected schema build"]);
		assert.strictEqual(checked.verdict.counts, "1 would write");
	});

	it("a gate failure lists its findings as issues, a blocking one as an error", () => {
		const run = view(report({ schemas: [gateFailed], gateFailed: true, wrote: false }), "gate-failed");
		assert.deepStrictEqual(
			run.issues.map((issue) => [issue.level, issue.code, issue.file, issue.text]),
			[
				["error", "UnresolvedRef", "schemas/broken.json", 'broken at "#/properties/x": ref not found'],
				["warning", "validator", "schemas/broken.json", 'broken at "#/properties/y": odd'],
			],
		);
		assert.deepStrictEqual(
			[run.verdict.tone, run.verdict.label, run.verdict.counts],
			["error", "gate failed", "1 gate failed"],
		);
	});

	it("a stale check says what to run", () => {
		const run = view(report({ mode: "check", schemas: [wouldWrite, unchanged], wrote: false }), "stale");
		assert.deepStrictEqual(run.hints, ["run: effected schema build"]);
		assert.deepStrictEqual(
			[run.verdict.tone, run.verdict.label, run.verdict.counts],
			["error", "stale", "1 would write, 1 unchanged"],
		);
	});

	it("a check stale only by an orphaned output says to delete it, since a build never will", () => {
		const run = view(
			report({ mode: "check", schemas: [unchanged], wrote: false, orphaned: ["schemas/old.json"] }),
			"stale",
		);
		assert.deepStrictEqual(run.hints, ["delete each orphaned output by hand"]);
		assert.strictEqual(run.verdict.counts, "1 unchanged, 1 orphaned");
		assert.strictEqual(run.groups[1]?.rows[0]?.state, "failed");
	});

	it("a check stale only by its catalog counts the catalog documents", () => {
		const run = view(
			report({
				mode: "check",
				schemas: [unchanged],
				wrote: false,
				catalog: CatalogReport.make({
					slice: { path: "s.json", entries: 1, outcome: "unchanged" },
					merged: {
						path: "c.json",
						entries: 1,
						outcome: "would-write",
						slices: ["s.json"],
						conflicts: [],
						invalid: [],
					},
				}),
			}),
			"stale",
		);
		assert.strictEqual(run.verdict.counts, "1 unchanged, 1 catalog document would write");
		assert.deepStrictEqual(run.hints, ["run: effected schema build"]);
	});

	it("a clean check is current, and a build counts what it wrote", () => {
		const checked = view(report({ mode: "check", schemas: [unchanged], wrote: false }));
		assert.deepStrictEqual(
			[checked.verdict.tone, checked.verdict.label, checked.verdict.counts, checked.verdict.wallMs],
			["success", "current", "1 unchanged", 210],
		);
		const built = view(report(), "ok", null);
		assert.deepStrictEqual(built.verdict, {
			tone: "success",
			label: "built 2 schemas",
			counts: "1 written, 1 unchanged",
		});
	});

	it("carries each changed document's diff", () => {
		assert.deepStrictEqual(view(report()).diffs, [{ path: "schemas/okfit.json", diff }]);
	});

	it("the catalog group holds the slice, the merged catalog and each orphaned document", () => {
		const run = view(
			report({
				catalog: CatalogReport.make({
					slice: { path: "schemas/catalogs/okfit.json", entries: 1, outcome: "written", caseFoldedMatch: "Okfit.json" },
					merged: {
						path: "schemas/catalog.json",
						entries: 2,
						outcome: "unchanged",
						slices: ["a.json", "b.json"],
						conflicts: [],
						invalid: [],
					},
				}),
				orphaned: ["schemas/old.json"],
			}),
		);
		assert.deepStrictEqual(rowsOf(run, "catalog"), [
			[
				"slice",
				"done",
				["1 entry", "written", "schemas/catalogs/okfit.json"],
				"claimed Okfit.json by case-folded match",
			],
			["merged", "unchanged", ["2 entries from 2 slices", "unchanged", "schemas/catalog.json"], undefined],
			[
				"orphaned",
				"done",
				["", "orphaned", "schemas/old.json"],
				"nothing claims it: delete it by hand, build never will",
			],
		]);
	});

	it("an orphaned slice or catalog says who must delete it", () => {
		const run = view(
			report({
				catalog: CatalogReport.make({
					slice: { path: "s.json", entries: 0, outcome: "orphaned" },
					merged: { path: "c.json", entries: 0, outcome: "orphaned", slices: [], conflicts: [], invalid: [] },
				}),
			}),
		);
		assert.deepStrictEqual(
			rowsOf(run, "catalog")?.map((row) => row[3]),
			[
				"no schema declares a catalog: delete it by hand, build never will",
				"no catalog slice remains: delete it by hand, build never will",
			],
		);
	});

	it("a blocked catalog fails its row and names each conflict and invalid slice as an error", () => {
		const run = view(
			report({
				catalog: CatalogReport.make({
					merged: {
						path: "schemas/catalog.json",
						entries: 0,
						outcome: "blocked",
						slices: ["a.json", "b.json"],
						conflicts: [
							{ kind: "url", url: "https://x/y.json", slices: ["/repo/a.json", "/repo/sub/b.json"] },
							{ kind: "name", name: "dup", slices: ["a.json", "b.json"] },
						],
						invalid: [{ path: "c.json", reason: "not JSON" }],
					},
				}),
			}),
			"catalog-blocked",
		);
		assert.deepStrictEqual(rowsOf(run, "catalog"), [
			[
				"merged",
				"failed",
				["0 entries from 2 slices", "blocked", "schemas/catalog.json"],
				"not written: fix the slices",
			],
		]);
		assert.deepStrictEqual(
			run.issues.map((issue) => [issue.level, issue.source, issue.file, issue.text]),
			[
				["error", "catalog", undefined, "url https://x/y.json advertised by a.json, sub/b.json"],
				["error", "catalog", undefined, "name dup advertised by a.json, b.json"],
				["error", "catalog", "c.json", "slice is invalid: not JSON"],
			],
		);
		assert.deepStrictEqual([run.verdict.label, run.hints], ["catalog blocked", ["fix the catalog slices named above"]]);
	});

	it("the blocks are the drift policy, each schema's rules and frozen versions, and each document's keyword changes", () => {
		const changes = DocumentDiff.KeywordChanges.make({
			total: 12,
			annotationEdits: ["removed"],
			entries: [
				DocumentDiff.KeywordChange.make({ path: "", keyword: "title", kind: "annotation", change: "removed" }),
				DocumentDiff.KeywordChange.make({
					path: "/properties/a",
					keyword: "type",
					kind: "contract",
					change: "changed",
					family: "vscode",
				}),
			],
		});
		const run = view(
			report({
				override: RunOverride.make({ drift: "strict", allow: ["annotations"] }),
				schemas: [
					schema("a", { outcome: "written", change: "contract", changes, frozen: [version("1.0"), version("1.1")] }),
				],
			}),
		);
		assert.deepStrictEqual(
			run.blocks.map((block) => [block.title, block.ci, block.rows.map(texts)]),
			[
				[
					"config",
					undefined,
					[
						["drift", "strict, allow annotations (flag)"],
						["on-drift", "error"],
					],
				],
				["rules", undefined, [["a", "semantic", "frozen 1.0, 1.1"]]],
				[
					"a changes",
					true,
					[
						["removed", "title", "annotation", "the document root"],
						["changed", "type", "contract, vscode", "/properties/a"],
						["… 10 more keyword changes"],
					],
				],
			],
		);
		assert.deepStrictEqual(texts(view(report()).blocks[0]?.rows[0] ?? []), ["drift", "per schema (config)"]);
	});
});

describe("reduceSchema", () => {
	const fold = (events: ReadonlyArray<SchemaProgress>) =>
		events.reduce(
			(state, event) => reduceSchema(state, event, CWD),
			initialSchema("build", "/repo/lib/schemastore.config.ts", CWD),
		);

	it("Started creates a pending row per schema, and the header names the config", () => {
		const started = fold([{ _tag: "Started", names: ["okfit", "plain"] }]);
		assert.strictEqual(started.command, "effected schema build");
		assert.strictEqual(started.subject, "lib/schemastore.config.ts");
		assert.deepStrictEqual(rowsOf(started), [
			["okfit", "pending", [], undefined],
			["plain", "pending", [], undefined],
		]);
	});

	it("Started names the config the engine loaded, which a discovered config's header has not got yet", () => {
		const started = reduceSchema(
			initialSchema("check", "", CWD),
			{ _tag: "Started", names: ["a"], configPath: "/repo/lib/found.config.ts" },
			CWD,
		);
		assert.strictEqual(started.subject, "lib/found.config.ts");
		assert.deepStrictEqual(started.subjectLink, { file: "/repo/lib/found.config.ts" });
	});

	it("SchemaChecked says what the check alone found, still running", () => {
		const checked = fold([
			{ _tag: "Started", names: ["a", "b", "c", "d"] },
			{ _tag: "SchemaChecked", name: "a", change: "none", action: "write", verdict: "write", blocked: false },
			{ _tag: "SchemaChecked", name: "b", change: "contract", action: "bump", verdict: "drift", blocked: false },
			{ _tag: "SchemaChecked", name: "c", change: "annotations", action: "write", verdict: "write", blocked: false },
			{ _tag: "SchemaChecked", name: "d", change: "none", action: "write", verdict: "write", blocked: true },
		]);
		assert.deepStrictEqual(rowsOf(checked), [
			["a", "running", ["", "none"], undefined],
			["b", "running", ["", "contract", "drift"], undefined],
			["c", "running", ["", "annotations"], undefined],
			["d", "running", ["", "none", "gate failed"], undefined],
		]);
	});

	it("folding Started, SchemaChecked and SchemaDone yields the schemas group fromSchemaRun builds", () => {
		const schemas = [written, unchanged, drift, held, gateFailed];
		const folded = fold([
			{ _tag: "Started", names: schemas.map((entry) => entry.name) },
			...schemas.flatMap(
				(entry): ReadonlyArray<SchemaProgress> => [
					{
						_tag: "SchemaChecked",
						name: entry.name,
						change: entry.change,
						action: entry.action,
						verdict: entry.verdict,
						blocked: false,
					},
					{ _tag: "SchemaDone", report: entry },
				],
			),
		]);
		assert.deepStrictEqual(folded.groups[0], view(report({ schemas }), "gate-failed").groups[0]);
	});

	it("an event for a schema that was never named leaves the view unchanged", () => {
		const before = fold([{ _tag: "Started", names: ["a"] }]);
		assert.strictEqual(reduceSchema(before, { _tag: "SchemaDone", report: written }, CWD), before);
		assert.strictEqual(
			reduceSchema(
				before,
				{ _tag: "SchemaChecked", name: "zz", change: "none", action: "write", verdict: "write", blocked: false },
				CWD,
			),
			before,
		);
	});
});
