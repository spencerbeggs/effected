import { assert, describe, it } from "@effect/vitest";
import * as DocumentDiff from "@effected/schemastore/DocumentDiff";
import * as DriftPolicy from "@effected/schemastore/DriftPolicy";
import * as SchemaPipeline from "@effected/schemastore/SchemaPipeline";
import type * as SchemaVersioning from "@effected/schemastore/SchemaVersioning";
import { Schema } from "effect";
import { Report } from "../../src/schema/Report.js";
import { CatalogReport, DocumentLineDiff, RunOverride, RunReport, SchemaReport } from "../../src/schema/RunReport.js";
import { VersionMismatch } from "../../src/schema/VersionCheck.js";

const version = (label: string): SchemaVersioning.SchemaVersion => label as SchemaVersioning.SchemaVersion;

// ── Fixture A: a clean build ────────────────────────────────────────────────

const writtenSchema = SchemaReport.make({
	$id: "https://example.com/schemas/1.2/okfit-1.2.json",
	path: "schemas/1.2/okfit-1.2.json",
	name: "okfit",
	version: version("1.2"),
	change: "created",
	verdict: "write",
	rules: DriftPolicy.presets.semantic,
	action: "write",
	outcome: "written",
	findings: [],
	frozen: [],
});

const unchangedSchema = SchemaReport.make({
	$id: "https://example.com/schemas/plain.json",
	path: "schemas/plain.json",
	name: "plain",
	change: "none",
	verdict: "write",
	rules: DriftPolicy.presets.semantic,
	action: "write",
	outcome: "unchanged",
	findings: [],
	frozen: [],
});

const writtenCatalog = CatalogReport.make({
	slice: { path: "schemas/catalogs/okfit.json", entries: 1, outcome: "written" },
	merged: {
		path: "schemas/catalog.json",
		entries: 2,
		outcome: "written",
		slices: ["schemas/catalogs/okfit.json", "schemas/catalogs/other.json"],
		conflicts: [],
		invalid: [],
	},
});

const cleanBuild = RunReport.make({
	mode: "build",
	configPath: "/repo/schemastore.config.ts",
	onDrift: "error",
	schemas: [writtenSchema, unchangedSchema],
	catalog: writtenCatalog,
	drifted: false,
	gateFailed: false,
	wrote: true,
});

// ── Fixture B: contract drift + a held schema + a gate failure ─────────────

const driftSchema = SchemaReport.make({
	$id: "https://example.com/schemas/1.2/okfit-1.2.json",
	path: "schemas/1.2/okfit-1.2.json",
	name: "okfit",
	version: version("1.2"),
	change: "contract",
	verdict: "drift",
	rules: DriftPolicy.presets.strict,
	action: "bump",
	outcome: "drift",
	nextVersion: version("1.3"),
	findings: [],
	frozen: [],
});

const heldSchema = SchemaReport.make({
	$id: "https://example.com/schemas/held.json",
	path: "schemas/held.json",
	name: "held",
	change: "none",
	verdict: "write",
	rules: DriftPolicy.presets.strict,
	action: "write",
	outcome: "held",
	findings: [],
	frozen: [],
});

const gateFailedSchema = SchemaReport.make({
	$id: "https://example.com/schemas/broken.json",
	path: "schemas/broken.json",
	name: "broken",
	change: "none",
	verdict: "write",
	rules: DriftPolicy.presets.strict,
	action: "write",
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
			severity: "warning",
			path: "#/properties/y",
			message: "invalid",
		}),
	],
	frozen: [],
});

const heldCatalog = CatalogReport.make({
	slice: { path: "schemas/catalogs/okfit.json", entries: 1, outcome: "held" },
	merged: {
		path: "schemas/catalog.json",
		entries: 1,
		outcome: "held",
		slices: ["schemas/catalogs/okfit.json"],
		conflicts: [],
		invalid: [],
	},
});

const driftAndGate = RunReport.make({
	mode: "build",
	configPath: "/repo/schemastore.config.ts",
	override: RunOverride.make({ drift: "strict" }),
	onDrift: "error",
	schemas: [driftSchema, heldSchema, gateFailedSchema],
	catalog: heldCatalog,
	drifted: true,
	gateFailed: true,
	wrote: false,
});

// ── Fixture C: a warn-mode drift that WAS written ───────────────────────────

const warnDriftSchema = SchemaReport.make({
	$id: "https://example.com/schemas/1.2/okfit-1.2.json",
	path: "schemas/1.2/okfit-1.2.json",
	name: "okfit",
	version: version("1.2"),
	change: "contract",
	verdict: "drift",
	rules: DriftPolicy.presets.semantic,
	action: "bump",
	outcome: "written",
	nextVersion: version("1.3"),
	findings: [],
	frozen: [],
});

const warnBuild = RunReport.make({
	mode: "build",
	configPath: "/repo/schemastore.config.ts",
	onDrift: "warn",
	schemas: [warnDriftSchema],
	drifted: true,
	gateFailed: false,
	wrote: true,
});

// ── Fixture E: a schema carrying open rules and frozen labels, under a
// per-schema (no flag-forced) report ────────────────────────────────────────

const frozenSchema = SchemaReport.make({
	$id: "https://example.com/schemas/pinned-4.1.0.json",
	path: "schemas/pinned-4.1.0.json",
	name: "pinned",
	version: version("4.1.0"),
	change: "none",
	verdict: "write",
	rules: DriftPolicy.presets.open,
	action: "write",
	outcome: "unchanged",
	findings: [],
	frozen: [version("4.0.0"), version("4.1.0")],
});

const frozenBuild = RunReport.make({
	mode: "build",
	configPath: "/repo/schemastore.config.ts",
	onDrift: "error",
	schemas: [frozenSchema],
	drifted: false,
	gateFailed: false,
	wrote: false,
});

// ── Fixture F: a check that found documents at sibling shapes of derived
// paths (#747) — one line per orphan, in config order, remedy on the line.
// The renderer does not interpret the paths; these are just two shapes. ────

const orphanedCheck = RunReport.make({
	mode: "check",
	configPath: "/repo/schemastore.config.ts",
	onDrift: "error",
	schemas: [unchangedSchema],
	orphaned: ["schemas/1.2/okfit.json", "schemas/okfit-1.2.json"],
	drifted: false,
	gateFailed: false,
	wrote: false,
});

// A merge blocked by a URL two slices advertise and a slice that is not a
// catalog entry array; an orphaned slice beside it.
const blockedCheck = RunReport.make({
	mode: "check",
	configPath: "/repo/schemastore.config.ts",
	onDrift: "error",
	schemas: [unchangedSchema],
	catalog: {
		slice: { path: "schemas/catalogs/okfit.json", entries: 0, outcome: "orphaned" },
		merged: {
			path: "schemas/catalog.json",
			entries: 2,
			outcome: "blocked",
			slices: ["schemas/catalogs/a.json", "schemas/catalogs/b.json"],
			conflicts: [
				{
					kind: "url",
					url: "https://example.com/a.json",
					slices: ["schemas/catalogs/a.json", "schemas/catalogs/b.json"],
				},
				{ kind: "name", name: "tool.toml", slices: ["schemas/catalogs/a.json", "schemas/catalogs/c.json"] },
			],
			invalid: [{ path: "schemas/catalogs/broken.json", reason: 'Expected no excess property at [0]["extra"]' }],
		},
	},
	drifted: false,
	gateFailed: false,
	wrote: false,
});

// ── Fixture: keyword changes under a written, would-write and drift line ─────

const lostAnnotations = DocumentDiff.KeywordChanges.make({
	entries: [
		DocumentDiff.KeywordChange.make({
			path: "/properties/branch/title",
			keyword: "title",
			kind: "annotation",
			change: "removed",
		}),
		DocumentDiff.KeywordChange.make({
			path: "/properties/branch/x-ai-hint",
			keyword: "x-ai-hint",
			kind: "annotation",
			change: "changed",
			family: "ai",
		}),
	],
	total: 2,
	annotationEdits: ["changed", "removed"],
});

const annotationsSchema = (outcome: "written" | "would-write" | "drift", changes: DocumentDiff.KeywordChanges) =>
	SchemaReport.make({
		$id: "https://example.com/schemas/config.json",
		path: "schemas/config.json",
		name: "config",
		change: "annotations",
		verdict: outcome === "drift" ? "drift" : "write",
		rules: DriftPolicy.presets.semantic,
		action: outcome === "drift" ? "bump" : "write",
		outcome,
		findings: [],
		frozen: [],
		changes,
	});

const keywordRun = (mode: "build" | "check", schema: SchemaReport) =>
	RunReport.make({
		mode,
		configPath: "schemastore.config.ts",
		onDrift: "error",
		schemas: [schema],
		drifted: schema.verdict === "drift",
		gateFailed: false,
		wrote: schema.outcome === "written",
	});

describe("Report.rulesLabel", () => {
	it("labels rules by preset, else spells them out, naming annotation edits only where they differ", () => {
		assert.strictEqual(Report.rulesLabel(DriftPolicy.presets.strict), "strict");
		assert.strictEqual(
			Report.rulesLabel(DriftPolicy.rules({ annotations: "refuse", contract: "write" })),
			"annotations refuse; contract write",
		);
		assert.strictEqual(
			Report.rulesLabel(DriftPolicy.rules({ annotations: { removed: "refuse" } })),
			"annotations added write, changed write, removed refuse; contract bump",
		);
	});
});

describe("Report.json", () => {
	it("carries keyword changes on the schema", () => {
		const document = JSON.parse(Report.json(keywordRun("check", annotationsSchema("would-write", lostAnnotations))));
		assert.deepStrictEqual(document.schemas[0].changes, {
			entries: [
				{ path: "/properties/branch/title", keyword: "title", kind: "annotation", change: "removed" },
				{
					path: "/properties/branch/x-ai-hint",
					keyword: "x-ai-hint",
					kind: "annotation",
					change: "changed",
					family: "ai",
				},
			],
			total: 2,
			annotationEdits: ["changed", "removed"],
		});
		const decoded = Schema.decodeUnknownSync(RunReport.Json)(document);
		assert.strictEqual(decoded.schemas[0]?.changes?.total, 2);
	});

	it("round-trips the clean build", () => {
		const doc = JSON.parse(Report.json(cleanBuild)) as Record<string, unknown>;
		assert.strictEqual(doc.mode, "build");
		assert.strictEqual(doc.configPath, "/repo/schemastore.config.ts");
		assert.deepStrictEqual(doc.drift, { onDrift: "error" });
		assert.strictEqual(Array.isArray(doc.schemas), true);
		const schemas = doc.schemas as ReadonlyArray<Record<string, unknown>>;
		assert.strictEqual(schemas.length, 2);
		assert.deepStrictEqual(schemas[0], {
			$id: "https://example.com/schemas/1.2/okfit-1.2.json",
			path: "schemas/1.2/okfit-1.2.json",
			name: "okfit",
			version: "1.2",
			change: "created",
			rules: { annotations: { added: "write", changed: "write", removed: "write" }, contract: "bump" },
			action: "write",
			verdict: "write",
			outcome: "written",
			findings: [],
		});
		assert.deepStrictEqual(doc.catalog, {
			slice: { path: "schemas/catalogs/okfit.json", entries: 1, outcome: "written" },
			merged: {
				path: "schemas/catalog.json",
				entries: 2,
				outcome: "written",
				slices: ["schemas/catalogs/okfit.json", "schemas/catalogs/other.json"],
			},
		});
		assert.strictEqual(doc.drifted, false);
		assert.strictEqual(doc.gateFailed, false);
		assert.strictEqual(doc.wrote, true);
	});

	it("maps findings to plain objects and includes nextVersion when present", () => {
		const doc = JSON.parse(Report.json(driftAndGate)) as {
			drift: Record<string, unknown>;
			schemas: ReadonlyArray<Record<string, unknown>>;
		};
		assert.deepStrictEqual(doc.drift, { onDrift: "error", override: { drift: "strict" } });
		assert.deepStrictEqual(doc.schemas[0], {
			$id: "https://example.com/schemas/1.2/okfit-1.2.json",
			path: "schemas/1.2/okfit-1.2.json",
			name: "okfit",
			version: "1.2",
			change: "contract",
			rules: { annotations: { added: "bump", changed: "bump", removed: "bump" }, contract: "bump" },
			action: "bump",
			verdict: "drift",
			outcome: "drift",
			nextVersion: "1.3",
			findings: [],
		});
		assert.deepStrictEqual(doc.schemas[2]?.findings, [
			{ source: "lint", severity: "warning", check: "UnresolvedRef", path: "#/properties/x", message: "ref not found" },
			{ source: "validator", severity: "warning", path: "#/properties/y", message: "invalid" },
		]);
	});

	it("carries conflicts and invalid only on a merge that has them", () => {
		const doc = JSON.parse(Report.json(blockedCheck)) as { catalog: { merged: Record<string, unknown> } };
		assert.deepStrictEqual(doc.catalog.merged.conflicts, [
			{
				kind: "url",
				url: "https://example.com/a.json",
				slices: ["schemas/catalogs/a.json", "schemas/catalogs/b.json"],
			},
			{ kind: "name", name: "tool.toml", slices: ["schemas/catalogs/a.json", "schemas/catalogs/c.json"] },
		]);
		assert.deepStrictEqual(doc.catalog.merged.invalid, [
			{ path: "schemas/catalogs/broken.json", reason: 'Expected no excess property at [0]["extra"]' },
		]);
		const clean = JSON.parse(Report.json(cleanBuild)) as { catalog: { merged: Record<string, unknown> } };
		assert.isFalse(Object.hasOwn(clean.catalog.merged, "conflicts"));
		assert.isFalse(Object.hasOwn(clean.catalog.merged, "invalid"));
	});

	it("omits catalog when the report has none", () => {
		const doc = JSON.parse(Report.json(warnBuild)) as Record<string, unknown>;
		assert.isFalse(Object.hasOwn(doc, "catalog"));
	});

	it("carries orphaned when present and omits it when absent", () => {
		const orphaned = JSON.parse(Report.json(orphanedCheck)) as Record<string, unknown>;
		assert.deepStrictEqual(orphaned.orphaned, ["schemas/1.2/okfit.json", "schemas/okfit-1.2.json"]);
		const clean = JSON.parse(Report.json(cleanBuild)) as Record<string, unknown>;
		assert.isFalse(Object.hasOwn(clean, "orphaned"));
	});

	it("carries rules on every schema and frozen only when non-empty", () => {
		const doc = JSON.parse(Report.json(frozenBuild)) as { schemas: ReadonlyArray<Record<string, unknown>> };
		assert.deepStrictEqual(doc.schemas[0], {
			$id: "https://example.com/schemas/pinned-4.1.0.json",
			path: "schemas/pinned-4.1.0.json",
			name: "pinned",
			version: "4.1.0",
			change: "none",
			rules: { annotations: { added: "write", changed: "write", removed: "write" }, contract: "write" },
			action: "write",
			verdict: "write",
			outcome: "unchanged",
			frozen: ["4.0.0", "4.1.0"],
			findings: [],
		});
		const clean = JSON.parse(Report.json(cleanBuild)) as { schemas: ReadonlyArray<Record<string, unknown>> };
		assert.isFalse(Object.hasOwn(clean.schemas[0] as object, "frozen"));
	});
});

describe("Report.json with a version mismatch", () => {
	const mismatch = VersionMismatch.make({
		tool: "2.0.0",
		found: [{ where: "config", version: "1.0.0" }],
		message: "m",
	});

	it("carries it as the last top-level key, encoded", () => {
		const doc = JSON.parse(Report.json(cleanBuild, mismatch)) as Record<string, unknown>;
		assert.strictEqual(Object.keys(doc).at(-1), "versionMismatch");
		assert.deepStrictEqual(doc.versionMismatch, {
			tool: "2.0.0",
			found: [{ where: "config", version: "1.0.0" }],
			message: "m",
		});
	});

	it("changes nothing without one", () => {
		assert.strictEqual(Report.json(cleanBuild, undefined), Report.json(cleanBuild));
		assert.notInclude(Report.json(cleanBuild), "versionMismatch");
	});
});

describe("RunReport.Json", () => {
	const reports = { cleanBuild, driftAndGate, warnBuild, frozenBuild, orphanedCheck, blockedCheck };

	for (const [name, report] of Object.entries(reports)) {
		it(`${name} encodes to the document Report.json prints, and decodes back`, () => {
			const encoded = Schema.encodeSync(RunReport.Json)(report);
			assert.strictEqual(JSON.stringify(encoded, null, "\t"), Report.json(report));
			const decoded = Schema.decodeUnknownSync(RunReport.Json)(JSON.parse(Report.json(report)));
			assert.instanceOf(decoded, RunReport);
			assert.deepStrictEqual(Schema.encodeSync(RunReport)(decoded), Schema.encodeSync(RunReport)(report));
		});
	}

	it("keeps the documented key order", () => {
		const doc = JSON.parse(Report.json(frozenBuild)) as Record<string, unknown> & {
			schemas: ReadonlyArray<Record<string, unknown>>;
		};
		assert.deepStrictEqual(Object.keys(doc), [
			"mode",
			"configPath",
			"drift",
			"schemas",
			"drifted",
			"gateFailed",
			"wrote",
		]);
		assert.deepStrictEqual(Object.keys(doc.schemas[0] ?? {}), [
			"$id",
			"path",
			"name",
			"version",
			"change",
			"rules",
			"action",
			"verdict",
			"outcome",
			"frozen",
			"findings",
		]);
	});

	it("carries a diff when the report has one", () => {
		const report = RunReport.make({
			...cleanBuild,
			schemas: [SchemaReport.make({ ...writtenSchema, diff: DocumentLineDiff.make({ hunks: [], unified: "x\n" }) })],
		});
		const doc = JSON.parse(Report.json(report)) as { schemas: ReadonlyArray<{ diff?: unknown }> };
		assert.deepStrictEqual(doc.schemas[0]?.diff, { hunks: [], unified: "x\n" });
	});

	it("the MCP's encoding keeps the classes' own field names", () => {
		const encoded = Schema.encodeSync(RunReport)(cleanBuild) as { onDrift?: string; drift?: unknown };
		assert.strictEqual(encoded.onDrift, "error");
		assert.isUndefined(encoded.drift);
	});
});
