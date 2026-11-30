import { assert, describe, it } from "@effect/vitest";
import type { SchemaVersion } from "@effected/schemastore";
import { DriftPolicy, KeywordChange, KeywordChanges, PipelineFinding } from "@effected/schemastore";
import { Schema } from "effect";
import { Report } from "../../src/schema/Report.js";
import { CatalogReport, DocumentDiff, RunOverride, RunReport, SchemaReport } from "../../src/schema/RunReport.js";
import { VersionMismatch } from "../../src/schema/VersionCheck.js";

const version = (label: string): SchemaVersion => label as SchemaVersion;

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
		PipelineFinding.make({
			source: "lint",
			severity: "warning",
			check: "UnresolvedRef",
			path: "#/properties/x",
			message: "ref not found",
		}),
		PipelineFinding.make({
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

// ── Fixture D: a prerelease contract change has nothing to bump, so it is refused with no suggestion,
// so the drift line has no `suggest` clause. ────────────────────────────────

const prereleaseDriftSchema = SchemaReport.make({
	$id: "https://example.com/schemas/pre-2.0.0-beta.1.json",
	path: "schemas/pre-2.0.0-beta.1.json",
	name: "pre",
	version: version("2.0.0-beta.1"),
	change: "contract",
	verdict: "drift",
	rules: DriftPolicy.presets.semantic,
	action: "refuse",
	outcome: "drift",
	findings: [],
	frozen: [],
});

const prereleaseDriftBuild = RunReport.make({
	mode: "build",
	configPath: "/repo/schemastore.config.ts",
	onDrift: "error",
	schemas: [prereleaseDriftSchema],
	drifted: true,
	gateFailed: false,
	wrote: false,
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

const lostAnnotations = KeywordChanges.make({
	entries: [
		KeywordChange.make({ path: "/properties/branch/title", keyword: "title", kind: "annotation", change: "removed" }),
		KeywordChange.make({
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

const annotationsSchema = (outcome: "written" | "would-write" | "drift", changes: KeywordChanges) =>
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

describe("Report.human", () => {
	it("renders an orphaned slice and a blocked merge with one line per problem", () => {
		assert.deepStrictEqual(Report.human(blockedCheck), [
			"unchanged schemas/plain.json [rules semantic]",
			"orphaned catalog slice schemas/catalogs/okfit.json (no schema declares a catalog; the merged catalog keeps advertising its entries until it is deleted — delete it by hand; build never will)",
			"CATALOG BLOCKED schemas/catalog.json (not written: fix the slices below)",
			"  url https://example.com/a.json advertised by schemas/catalogs/a.json, schemas/catalogs/b.json",
			"  name tool.toml advertised by schemas/catalogs/a.json, schemas/catalogs/c.json",
			'  slice schemas/catalogs/broken.json is invalid: Expected no excess property at [0]["extra"]',
			"1 schema(s): 0 written, 1 unchanged, 0 drift, 0 gate failed — drift per schema (config), on-drift error",
		]);
	});

	it("renders a case-folded slice claim on the slice line, in JSON and in the step summary", () => {
		const report = RunReport.make({
			...cleanBuild,
			catalog: {
				slice: {
					path: "schemas/catalogs/Docs.json",
					entries: 1,
					outcome: "written",
					caseFoldedMatch: "schemas/catalogs/docs.json",
				},
			},
		});
		assert.include(
			Report.human(report),
			'written catalog slice schemas/catalogs/Docs.json (1 entries; claimed schemas/catalogs/docs.json by case-folded match for "Docs")',
		);
		const doc = JSON.parse(Report.json(report)) as { catalog: { slice: Record<string, unknown> } };
		assert.strictEqual(doc.catalog.slice.caseFoldedMatch, "schemas/catalogs/docs.json");
		assert.include(
			Report.markdown(report),
			"| slice | schemas/catalogs/Docs.json | 1 | written (case-folded match: schemas/catalogs/docs.json) |",
		);
		const plain = JSON.parse(Report.json(cleanBuild)) as { catalog: { slice: Record<string, unknown> } };
		assert.isFalse(Object.hasOwn(plain.catalog.slice, "caseFoldedMatch"));
	});

	it("renders an orphaned merged catalog", () => {
		const report = RunReport.make({
			...orphanedCheck,
			catalog: {
				merged: {
					path: "schemas/catalog.json",
					entries: 0,
					outcome: "orphaned",
					slices: [],
					conflicts: [],
					invalid: [],
				},
			},
		});
		assert.include(
			Report.human(report),
			"orphaned catalog schemas/catalog.json (no catalog slice remains — delete it by hand; build never will)",
		);
	});

	it("renders a clean build", () => {
		assert.deepStrictEqual(Report.human(cleanBuild), [
			"written (created) schemas/1.2/okfit-1.2.json [rules semantic]",
			"unchanged schemas/plain.json [rules semantic]",
			"written catalog slice schemas/catalogs/okfit.json (1 entries)",
			"written catalog schemas/catalog.json (2 entries from 2 slice(s))",
			"2 schema(s): 1 written, 1 unchanged, 0 drift, 0 gate failed — drift per schema (config), on-drift error",
		]);
	});

	it("appends the rules and frozen suffixes in per-schema mode", () => {
		assert.deepStrictEqual(Report.human(frozenBuild), [
			"unchanged schemas/pinned-4.1.0.json [rules open] (frozen: 4.0.0, 4.1.0)",
			"1 schema(s): 0 written, 1 unchanged, 0 drift, 0 gate failed — drift per schema (config), on-drift error",
		]);
	});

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

	it("names a flag override in the summary, preset and allow together", () => {
		const report = RunReport.make({
			...frozenBuild,
			override: RunOverride.make({ drift: "strict", allow: ["annotations"] }),
		});
		const lines = Report.human(report);
		assert.strictEqual(
			lines[0],
			"unchanged schemas/pinned-4.1.0.json (frozen: 4.0.0, 4.1.0)",
			"no per-schema rules under a flag",
		);
		assert.match(lines.at(-1) ?? "", /drift strict, allow annotations \(flag\), on-drift error$/);
	});

	it("words a refused drift by its action", () => {
		const { version: _version, ...unversioned } = prereleaseDriftSchema;
		const refused = RunReport.make({ ...prereleaseDriftBuild, schemas: [SchemaReport.make(unversioned)] });
		assert.match(Report.human(refused)[0] ?? "", /^DRIFT contract, refused by its rules — /);
	});

	it("renders a contract drift, a held schema and a gate failure", () => {
		assert.deepStrictEqual(Report.human(driftAndGate), [
			"DRIFT contract at 1.2, needs a version bump → suggest 1.3 — schemas/1.2/okfit-1.2.json",
			"held (gate failed elsewhere) schemas/held.json",
			"GATE FAILED schemas/broken.json (2 blocking finding(s))",
			'  UnresolvedRef at "#/properties/x": ref not found',
			'  validator at "#/properties/y": invalid',
			"held catalog slice schemas/catalogs/okfit.json (1 entries)",
			"held catalog schemas/catalog.json (1 entries from 1 slice(s))",
			"3 schema(s): 0 written, 0 unchanged, 1 drift, 1 gate failed — drift strict (flag), on-drift error",
		]);
	});

	it("renders a prerelease contract drift with no suggest clause", () => {
		assert.deepStrictEqual(Report.human(prereleaseDriftBuild), [
			"DRIFT contract at 2.0.0-beta.1, refused by its rules — schemas/pre-2.0.0-beta.1.json [rules semantic]",
			"1 schema(s): 0 written, 0 unchanged, 1 drift, 0 gate failed — drift per schema (config), on-drift error",
		]);
	});

	it("lists each keyword change beneath a written, would-write and drift line", () => {
		const beneath = [
			"  removed title (annotation) at /properties/branch/title",
			"  changed x-ai-hint (annotation, ai) at /properties/branch/x-ai-hint",
		];
		assert.deepStrictEqual(
			Report.human(keywordRun("build", annotationsSchema("written", lostAnnotations))).slice(0, 3),
			["written (annotations) schemas/config.json [rules semantic]", ...beneath],
		);
		assert.deepStrictEqual(
			Report.human(keywordRun("check", annotationsSchema("would-write", lostAnnotations))).slice(0, 3),
			["would write (annotations) schemas/config.json [rules semantic]", ...beneath],
		);
		assert.deepStrictEqual(Report.human(keywordRun("check", annotationsSchema("drift", lostAnnotations))).slice(0, 3), [
			"DRIFT annotations, needs a version bump — schemas/config.json [rules semantic]",
			...beneath,
		]);
	});

	it("caps the keyword lines and counts the rest", () => {
		const many = KeywordChanges.make({
			entries: Array.from({ length: 50 }, (_, index) =>
				KeywordChange.make({
					path: `/properties/p${index}/description`,
					keyword: "description",
					kind: "annotation",
					change: "removed",
				}),
			),
			total: 120,
			annotationEdits: ["removed"],
		});
		const lines = Report.human(keywordRun("build", annotationsSchema("written", many)));
		assert.strictEqual(lines.filter((line) => line.startsWith("  removed description")).length, 10);
		assert.include(lines, "  … 110 more keyword change(s)");
	});

	it("renders one line per orphaned document, before the summary", () => {
		assert.deepStrictEqual(Report.human(orphanedCheck), [
			"unchanged schemas/plain.json [rules semantic]",
			"orphaned document schemas/1.2/okfit.json (no target, frozen version, or catalog entry claims it — delete it by hand; build never will)",
			"orphaned document schemas/okfit-1.2.json (no target, frozen version, or catalog entry claims it — delete it by hand; build never will)",
			"1 schema(s): 0 written, 1 unchanged, 0 drift, 0 gate failed — drift per schema (config), on-drift error",
		]);
	});
});

describe("Report.warnings", () => {
	it("is empty when nothing drifted under warn", () => {
		assert.deepStrictEqual(Report.warnings(cleanBuild), []);
	});

	it("is empty when a drift was refused under onDrift: error", () => {
		assert.deepStrictEqual(Report.warnings(driftAndGate), []);
	});

	it("is empty when the gate failed under onDrift: warn — nothing was written", () => {
		const gateAndWarn = RunReport.make({
			...warnBuild,
			schemas: [{ ...warnDriftSchema, outcome: "held" }, gateFailedSchema],
			gateFailed: true,
			wrote: false,
		});
		assert.deepStrictEqual(Report.warnings(gateAndWarn), []);
	});

	it("carries one line per drifted-and-written schema under onDrift: warn", () => {
		assert.deepStrictEqual(Report.warnings(warnBuild), [
			"warning: DRIFT contract at 1.2, needs a version bump written under --on-drift=warn — schemas/1.2/okfit-1.2.json",
		]);
	});

	it("says what a build would write when the report came from check", () => {
		const warnCheck = RunReport.make({
			...warnBuild,
			mode: "check",
			schemas: [{ ...warnDriftSchema, outcome: "would-write" }],
			wrote: false,
		});
		assert.deepStrictEqual(Report.warnings(warnCheck), [
			"warning: DRIFT contract at 1.2, needs a version bump would write under --on-drift=warn — schemas/1.2/okfit-1.2.json",
		]);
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

describe("Report.markdown", () => {
	it("carries the header, the schema table and a clean verdict line", () => {
		const markdown = Report.markdown(cleanBuild);
		assert.include(markdown, "### effected schema build");
		assert.include(markdown, "| schema | version | frozen | rules | change | outcome |");
		assert.include(markdown, "**Drift:** none");
	});

	it("renders the frozen column, comma-joined when populated and empty when not", () => {
		const markdown = Report.markdown(frozenBuild);
		assert.include(markdown, "| pinned | 4.1.0 | 4.0.0, 4.1.0 | open | none | unchanged |");
		assert.include(Report.markdown(cleanBuild), "| okfit | 1.2 |  | semantic | created | written |");
	});

	it("ends with exactly one newline so a later append starts on its own line", () => {
		const markdown = Report.markdown(cleanBuild);
		assert.isTrue(markdown.endsWith("**Drift:** none\n"), JSON.stringify(markdown.slice(-24)));
		assert.isFalse(markdown.endsWith("\n\n"));
	});

	it("reports the gate verdict when the run failed its gate", () => {
		const markdown = Report.markdown(driftAndGate);
		assert.include(markdown, "**Gate:** 1 schema(s) failed");
	});

	it("reports the drift verdict when the run drifted but did not fail its gate", () => {
		const markdown = Report.markdown(warnBuild);
		assert.include(markdown, "**Drift:** 1 schema(s) drifted — drift per schema (config), on-drift warn");
	});

	it("renders a slice row and a merged row when the report has a catalog", () => {
		const markdown = Report.markdown(cleanBuild);
		assert.include(markdown, "| catalog | file | entries | outcome |");
		assert.include(markdown, "| slice | schemas/catalogs/okfit.json | 1 | written |");
		assert.include(markdown, "| merged | schemas/catalog.json | 2 | written |");
		assert.notInclude(markdown, "| catalog problem |");
	});

	it("renders a blocked merge's conflicts and invalid slices", () => {
		const markdown = Report.markdown(blockedCheck);
		assert.include(markdown, "| merged | schemas/catalog.json | 2 | blocked |");
		assert.include(markdown, "| url https://example.com/a.json | schemas/catalogs/a.json, schemas/catalogs/b.json |");
		assert.include(markdown, "| name tool.toml | schemas/catalogs/a.json, schemas/catalogs/c.json |");
		assert.include(markdown, '| invalid: Expected no excess property at [0]["extra"] | schemas/catalogs/broken.json |');
	});

	it("escapes pipes and newlines in every table cell, so an untrusted key cannot add a column", () => {
		const report = RunReport.make({
			...blockedCheck,
			catalog: {
				merged: {
					path: "schemas/catalog.json",
					entries: 0,
					outcome: "blocked",
					slices: [],
					conflicts: [],
					invalid: [
						{ path: "schemas/catalogs/a|b.json", reason: 'Expected no excess property at [0]["x|y"]\nsecond line' },
					],
				},
			},
		});
		const markdown = Report.markdown(report);
		assert.include(
			markdown,
			'| invalid: Expected no excess property at [0]["x\\|y"] second line | schemas/catalogs/a\\|b.json |',
		);
		// Every row of the problem table keeps exactly its two columns.
		const row = markdown.split("\n").find((line) => line.startsWith("| invalid:"));
		assert.isDefined(row);
		assert.strictEqual(row.replace(/\\\|/g, "").split("|").length - 2, 2);
	});

	it("escapes a backslash before a pipe, so an input `\\|` cannot turn into an escaped backslash and a live pipe", () => {
		const report = RunReport.make({
			...blockedCheck,
			catalog: {
				merged: {
					path: "schemas/catalog.json",
					entries: 0,
					outcome: "blocked",
					slices: [],
					conflicts: [],
					invalid: [{ path: "schemas/catalogs/a\\|b.json", reason: 'Expected no excess property at [0]["x\\|y"]' }],
				},
			},
		});
		const markdown = Report.markdown(report);
		// `\` → `\\` first, then `|` → `\|`: the input `\|` renders `\\\|`.
		assert.include(
			markdown,
			'| invalid: Expected no excess property at [0]["x\\\\\\|y"] | schemas/catalogs/a\\\\\\|b.json |',
		);
		// Strip escaped backslashes, then escaped pipes: what remains are the
		// live column separators, exactly three for two columns.
		const row = markdown.split("\n").find((line) => line.startsWith("| invalid:"));
		assert.isDefined(row);
		assert.strictEqual(row.replace(/\\\\/g, "").replace(/\\\|/g, "").split("|").length - 2, 2);
	});

	it("omits the catalog table when the report has none", () => {
		const markdown = Report.markdown(warnBuild);
		assert.notInclude(markdown, "| catalog |");
	});

	it("renders one orphaned-document row each when the report has them", () => {
		const markdown = Report.markdown(orphanedCheck);
		assert.include(markdown, "| orphaned document | claimed by |");
		assert.include(markdown, "| schemas/1.2/okfit.json | nothing — delete by hand |");
		assert.include(markdown, "| schemas/okfit-1.2.json | nothing — delete by hand |");
	});

	it("omits the orphaned table when the report has none", () => {
		assert.notInclude(Report.markdown(cleanBuild), "| orphaned document |");
	});
});

describe("Report.markdown diff blocks", () => {
	const diffOf = (unified: string) => DocumentDiff.make({ hunks: [], unified });
	const withDiff = (unified: string) =>
		RunReport.make({ ...cleanBuild, schemas: [SchemaReport.make({ ...writtenSchema, diff: diffOf(unified) })] });

	it("adds one fenced diff block per changed document and ends with a newline", () => {
		const markdown = Report.markdown(withDiff("--- a\n+++ a\n@@ -1,1 +1,1 @@\n-old\n+new\n"));
		assert.include(markdown, "**okfit** schemas/1.2/okfit-1.2.json");
		assert.include(markdown, "```diff\n--- a\n+++ a\n@@ -1,1 +1,1 @@\n-old\n+new\n```");
		assert.isTrue(markdown.endsWith("\n"));
		assert.notInclude(markdown, "more lines");
	});

	it("draws no block for a document with no diff", () => {
		assert.notInclude(Report.markdown(cleanBuild), "```");
	});

	it("caps a long diff with a tail, and the report keeps the whole of it", () => {
		const total = 250;
		const unified = `${Array.from({ length: total }, (_, i) => `+line ${i}`).join("\n")}\n`;
		const report = withDiff(unified);
		const markdown = Report.markdown(report);
		assert.include(markdown, "+line 199\n");
		assert.notInclude(markdown, "+line 200");
		assert.include(markdown, "… 50 more lines");
		assert.strictEqual(report.schemas[0]?.diff?.unified, unified);
	});

	it("a diff holding a code fence cannot close its own block", () => {
		const markdown = Report.markdown(withDiff('+"description": "```ts"\n'));
		assert.include(markdown, '````diff\n+"description": "```ts"\n````');
	});

	it("keeps diff text out of the human lines", () => {
		const lines = Report.human(withDiff("--- a\n+secret-marker\n"));
		assert.isFalse(lines.some((line) => line.includes("secret-marker")));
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
			schemas: [SchemaReport.make({ ...writtenSchema, diff: DocumentDiff.make({ hunks: [], unified: "x\n" }) })],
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
