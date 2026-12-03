// `schema build` and `schema check` as a run view: the finished report, and the same rows folded from progress.

import { Fmt } from "@effected/cli-kit";
import type {
	CatalogConflict,
	RunReport,
	SchemaProgress,
	SchemaReport,
	SchemaRunResult,
} from "@effected/engine/schema";
import { Report } from "@effected/engine/schema";
import type { Block, Cell, Group, Issue, Row, RunView, Tone } from "../RunView.js";

/** How many keyword changes a block lists; the report counts every one in `total`. */
const KEYWORD_CHANGES = 10;

const BY_HAND = "delete it by hand, build never will";

/** A path under `cwd` as the report shows it, and any other path as it is. */
const shown = (cwd: string, file: string): string => (file.startsWith(`${cwd}/`) ? file.slice(cwd.length + 1) : file);

/** Where a path is on disk: itself when absolute, and under `cwd` otherwise. */
const onDisk = (cwd: string, file: string): string =>
	file.startsWith("/") || /^[A-Za-z]:[\\/]/.test(file) ? file : `${cwd}/${file}`;

const linked = (cwd: string, file: string): Cell => ({ text: shown(cwd, file), link: { file: onDisk(cwd, file) } });

type Outcome = SchemaReport["outcome"] | "orphaned" | "blocked";

const OUTCOME: Readonly<
	Record<Outcome, { readonly label: string; readonly tone: Tone; readonly state: Row["state"] }>
> = {
	written: { label: "written", tone: "success", state: "done" },
	unchanged: { label: "unchanged", tone: "muted", state: "skipped" },
	// Only a check answers `would-write`, and it is what makes one stale.
	"would-write": { label: "would write", tone: "warning", state: "failed" },
	drift: { label: "drift", tone: "error", state: "failed" },
	// Held is not skipped: the document would have been written had a sibling not been refused.
	held: { label: "held", tone: "muted", state: "pending" },
	"gate-failed": { label: "gate failed", tone: "error", state: "failed" },
	orphaned: { label: "orphaned", tone: "warning", state: "done" },
	blocked: { label: "blocked", tone: "error", state: "failed" },
};

const outcomeCell = (outcome: Outcome): Cell => ({ text: OUTCOME[outcome].label, tone: OUTCOME[outcome].tone });

// The Runner blocks on a finding of severity `warning`, and owns no other blocking rule.
const blocking = (schema: SchemaReport): number =>
	schema.findings.filter((finding) => finding.severity === "warning").length;

/** What the rules call for on a drift: a bump names the version to move to. */
const driftAction = (schema: SchemaReport): string =>
	schema.action === "refuse"
		? "refused by its rules"
		: `needs a version bump${
				schema.nextVersion !== undefined && schema.nextVersion !== schema.version
					? `, suggest ${schema.nextVersion}`
					: ""
			}`;

const schemaRow = (schema: SchemaReport, cwd: string): Row => {
	const reason =
		schema.outcome === "drift"
			? driftAction(schema)
			: schema.outcome === "gate-failed"
				? Fmt.plural(blocking(schema), "blocking finding")
				: undefined;
	return {
		id: schema.name,
		name: schema.name,
		state: OUTCOME[schema.outcome].state,
		cells: [
			{ text: schema.version ?? "" },
			{ text: schema.change },
			outcomeCell(schema.outcome),
			linked(cwd, schema.path),
		],
		...(reason !== undefined ? { reason } : {}),
	};
};

const schemasGroup = (rows: ReadonlyArray<Row>): Group => ({
	id: "schemas",
	title: "schemas",
	list: { skippedNoun: "unchanged" },
	rows,
});

const conflictSubject = (conflict: CatalogConflict): string =>
	conflict.kind === "url" ? `url ${conflict.url}` : `name ${conflict.name}`;

const catalogGroup = (report: RunReport, cwd: string): ReadonlyArray<Group> => {
	const slice = report.catalog?.slice;
	const merged = report.catalog?.merged;
	// An orphan fails a check and a build only reports it.
	const orphanState: Row["state"] = report.mode === "check" ? "failed" : "done";
	const stateOf = (outcome: Outcome): Row["state"] => (outcome === "orphaned" ? orphanState : OUTCOME[outcome].state);
	const rows: ReadonlyArray<Row> = [
		...(slice !== undefined
			? [
					{
						id: "slice",
						name: "slice",
						state: stateOf(slice.outcome),
						cells: [
							{ text: Fmt.plural(slice.entries, "entry", "entries") },
							outcomeCell(slice.outcome),
							linked(cwd, slice.path),
						],
						...(slice.outcome === "orphaned"
							? { reason: `no schema declares a catalog: ${BY_HAND}` }
							: slice.caseFoldedMatch !== undefined
								? { reason: `claimed ${slice.caseFoldedMatch} by case-folded match` }
								: {}),
					},
				]
			: []),
		...(merged !== undefined
			? [
					{
						id: "merged",
						name: "merged",
						state: stateOf(merged.outcome),
						cells: [
							{
								text: `${Fmt.plural(merged.entries, "entry", "entries")} from ${Fmt.plural(merged.slices.length, "slice")}`,
							},
							outcomeCell(merged.outcome),
							linked(cwd, merged.path),
						],
						...(merged.outcome === "orphaned"
							? { reason: `no catalog slice remains: ${BY_HAND}` }
							: merged.outcome === "blocked"
								? { reason: "not written: fix the slices" }
								: {}),
					},
				]
			: []),
		...(report.orphaned ?? []).map(
			(orphan): Row => ({
				id: `orphaned ${orphan}`,
				name: "orphaned",
				state: orphanState,
				cells: [{ text: "" }, outcomeCell("orphaned"), linked(cwd, orphan)],
				reason: `nothing claims it: ${BY_HAND}`,
			}),
		),
	];
	return rows.length > 0 ? [{ id: "catalog", title: "catalog", list: { skippedNoun: "unchanged" }, rows }] : [];
};

/** Whether drift is let through: `--on-drift=warn`, and no failed gate, which stops every write. */
const warnsOnDrift = (report: RunReport): boolean => report.onDrift === "warn" && !report.gateFailed;

const issuesOf = (report: RunReport, cwd: string): ReadonlyArray<Issue> => {
	const at = (file: string) => ({ file: shown(cwd, file), link: { file: onDisk(cwd, file) } });
	const merged = report.catalog?.merged;
	const warned = warnsOnDrift(report);
	return [
		...report.schemas.flatMap((schema): ReadonlyArray<Issue> => {
			if (schema.outcome === "gate-failed") {
				return schema.findings.map((finding) => ({
					level: finding.severity === "warning" ? "error" : "warning",
					source: "schema",
					code: finding.label,
					...at(schema.path),
					text: `${schema.name} at "${finding.path}": ${finding.message}`,
				}));
			}
			// Before the refusal below: a check keeps the outcome `drift` under `warn`, though a build would write it.
			if (warned && schema.verdict === "drift") {
				return [
					{
						level: "warning",
						source: "schema",
						...at(schema.path),
						text: `${schema.name}: ${schema.change} drift ${report.mode === "build" ? "written" : "would write"} under --on-drift=warn`,
					},
				];
			}
			if (schema.outcome === "drift") {
				return [
					{
						level: "error",
						source: "schema",
						...at(schema.path),
						text: `${schema.name}: ${schema.change} change${schema.version !== undefined ? ` at ${schema.version}` : ""}, ${driftAction(schema)}`,
					},
				];
			}
			return [];
		}),
		...(merged?.outcome === "blocked"
			? [
					...merged.conflicts.map(
						(conflict): Issue => ({
							level: "error",
							source: "catalog",
							text: `${conflictSubject(conflict)} advertised by ${conflict.slices.map((slice) => shown(cwd, slice)).join(", ")}`,
						}),
					),
					...merged.invalid.map(
						(invalid): Issue => ({
							level: "error",
							source: "catalog",
							...at(invalid.path),
							text: `slice is invalid: ${invalid.reason}`,
						}),
					),
				]
			: []),
	];
};

const blocksOf = (report: RunReport): ReadonlyArray<Block> => {
	const override = report.override;
	const drift =
		override !== undefined
			? `${[
					...(override.drift !== undefined ? [override.drift] : []),
					...(override.allow !== undefined && override.allow.length > 0 ? [`allow ${override.allow.join(", ")}`] : []),
				].join(", ")} (flag)`
			: "per schema (config)";
	return [
		{
			title: "config",
			rows: [
				[{ text: "drift" }, { text: drift }],
				[{ text: "on-drift" }, { text: report.onDrift }],
			],
		},
		...(report.schemas.length > 0
			? [
					{
						title: "rules",
						rows: report.schemas.map(
							(schema): ReadonlyArray<Cell> => [
								{ text: schema.name },
								{ text: Report.rulesLabel(schema.rules) },
								...(schema.frozen.length > 0 ? [{ text: `frozen ${schema.frozen.join(", ")}` }] : []),
							],
						),
					},
				]
			: []),
		// Which keywords a document gained, lost or changed: a rewrite under a tolerance that ignores annotations still
		// says which titles and descriptions went.
		...report.schemas.flatMap((schema): ReadonlyArray<Block> => {
			const changes = schema.changes;
			if (changes === undefined || changes.entries.length === 0) return [];
			const listed = changes.entries.slice(0, KEYWORD_CHANGES);
			const rest = changes.total - listed.length;
			return [
				{
					title: `${schema.name} changes`,
					ci: true,
					rows: [
						...listed.map(
							(entry): ReadonlyArray<Cell> => [
								{ text: entry.change },
								{ text: entry.keyword },
								{ text: entry.family !== undefined ? `${entry.kind}, ${entry.family}` : entry.kind },
								{ text: entry.path === "" ? "the document root" : entry.path },
							],
						),
						...(rest > 0 ? [[{ text: `… ${Fmt.plural(rest, "more keyword change")}` }]] : []),
					],
				},
			];
		}),
	];
};

const COUNTED: ReadonlyArray<readonly [SchemaReport["outcome"], string]> = [
	["written", "written"],
	["would-write", "would write"],
	["unchanged", "unchanged"],
	["drift", "drift"],
	["held", "held"],
	["gate-failed", "gate failed"],
];

/** How many catalog documents a check would write, and how many outputs nothing claims. */
const staleOf = (report: RunReport): { readonly catalog: number; readonly orphaned: number } => {
	const outcomes = [report.catalog?.slice?.outcome, report.catalog?.merged?.outcome];
	return {
		catalog: outcomes.filter((outcome) => outcome === "would-write").length,
		orphaned: outcomes.filter((outcome) => outcome === "orphaned").length + (report.orphaned?.length ?? 0),
	};
};

const countsOf = (report: RunReport): string => {
	const stale = staleOf(report);
	return [
		...COUNTED.flatMap(([outcome, label]) => {
			const count = report.schemas.filter((schema) => schema.outcome === outcome).length;
			return count > 0 ? [`${count} ${label}`] : [];
		}),
		...(stale.catalog > 0 ? [`${Fmt.plural(stale.catalog, "catalog document")} would write`] : []),
		...(stale.orphaned > 0 ? [`${stale.orphaned} orphaned`] : []),
	].join(", ");
};

const VERDICT: Readonly<Record<Exclude<SchemaRunResult["verdict"], "ok">, string>> = {
	"gate-failed": "gate failed",
	drift: "drift",
	"catalog-blocked": "catalog blocked",
	stale: "stale",
};

const header = (mode: "build" | "check", configPath: string, cwd: string) => ({
	command: `effected schema ${mode}`,
	subject: shown(cwd, configPath),
	subjectLink: { file: onDisk(cwd, configPath) },
});

/** What {@link fromSchemaRun} reads of the engine's result. */
export type SchemaRunView = Pick<SchemaRunResult, "report" | "verdict"> & { readonly wallMs?: number };

/**
 * A finished `schema build` or `schema check` as a view.
 *
 * @remarks
 * The `schemas` group has a row per schema: its version, what changed, the outcome and the document, linked. A drift
 * and a failed gate are failed rows with the reason beside them, and each is an issue too, which gives a CI log its
 * annotation. A drift that `--on-drift=warn` let through is a warning. The `catalog` group holds the slice, the
 * merged catalog and each orphaned document. The blocks, drawn at the verbose level, are the drift policy, each
 * schema's rules and frozen versions, and each document's keyword changes, which a CI log shows at every level. The
 * `--force` and version-mismatch warnings are not here: the command logs them before the walk.
 *
 * @param result - the engine's report, its verdict and how long the run took
 * @param options - `cwd`, which paths are shown relative to and linked under, and when the run started
 */
export const fromSchemaRun = (
	result: SchemaRunView,
	options: { readonly cwd: string; readonly startedAt: string },
): RunView => {
	const { report, verdict } = result;
	const { cwd } = options;
	const issues = issuesOf(report, cwd);
	const drifted = warnsOnDrift(report) ? [] : report.schemas.filter((schema) => schema.outcome === "drift");
	const kinds = [...new Set(drifted.map((schema) => schema.change))].filter(
		(change) => change === "annotations" || change === "contract",
	);
	const failed = verdict !== "ok";
	const stale = staleOf(report);
	const wouldWrite =
		stale.catalog > 0 ||
		report.schemas.some(
			(schema) => schema.outcome === "would-write" || (schema.outcome === "drift" && warnsOnDrift(report)),
		);
	return {
		...header(report.mode, report.configPath, cwd),
		timestamp: options.startedAt,
		notices: [],
		groups: [
			...(report.schemas.length > 0 ? [schemasGroup(report.schemas.map((schema) => schemaRow(schema, cwd)))] : []),
			...catalogGroup(report, cwd),
		],
		blocks: blocksOf(report),
		issues,
		suppressed: [],
		diffs: report.schemas.flatMap((schema) =>
			schema.diff !== undefined ? [{ path: shown(cwd, schema.path), diff: schema.diff }] : [],
		),
		hints: [
			...(drifted.length > 0
				? [`bump the version${kinds.length > 0 ? `, or pass ${kinds.map((kind) => `--allow=${kind}`).join(" ")}` : ""}`]
				: []),
			...(verdict === "catalog-blocked" ? ["fix the catalog slices named above"] : []),
			// A build clears what it would write, and never an orphan.
			...(verdict === "stale" && wouldWrite ? ["run: effected schema build"] : []),
			...(verdict === "stale" && stale.orphaned > 0 ? ["delete each orphaned output by hand"] : []),
		],
		verdict: {
			tone: failed ? "error" : issues.length > 0 ? "warning" : "success",
			label: failed
				? VERDICT[verdict]
				: report.mode === "check"
					? "current"
					: `built ${Fmt.plural(report.schemas.length, "schema")}`,
			...(result.wallMs !== undefined ? { wallMs: result.wallMs } : {}),
			counts: countsOf(report),
		},
	};
};

/** The view before the walk has said anything: a header, and no row. */
export const initialSchema = (mode: "build" | "check", configPath: string, cwd: string): RunView => ({
	...header(mode, configPath, cwd),
	notices: [],
	groups: [],
	blocks: [],
	issues: [],
	suppressed: [],
	diffs: [],
	hints: [],
	verdict: { tone: "success", label: mode === "check" ? "checking" : "building", counts: "" },
});

/** The view with one schema's row replaced, or the same view when it has no such row. */
const withSchema = (view: RunView, name: string, change: (row: Row) => Row): RunView => {
	const group = view.groups.find((entry) => entry.id === "schemas");
	const row = group?.rows.find((entry) => entry.id === name);
	if (group === undefined || row === undefined) return view;
	return {
		...view,
		groups: view.groups.map((entry) =>
			entry === group
				? { ...group, rows: group.rows.map((current) => (current === row ? change(row) : current)) }
				: entry,
		),
	};
};

/**
 * The view after one progress event.
 *
 * @remarks
 * `Started` creates a pending row per schema. `SchemaChecked` says what the check alone established, with the row
 * still running: a sibling can yet hold it, which `SchemaDone` settles with the row {@link fromSchemaRun} builds. An
 * event for a schema `Started` did not name returns the same view.
 *
 * @param view - the view so far
 * @param event - the engine's progress
 * @param cwd - the directory document paths are linked under
 */
export const reduceSchema = (view: RunView, event: SchemaProgress, cwd: string): RunView => {
	switch (event._tag) {
		case "Started":
			return {
				...view,
				groups: [
					schemasGroup(event.names.map((name): Row => ({ id: name, name, state: "pending", cells: [] }))),
					...view.groups.filter((group) => group.id !== "schemas"),
				],
			};
		case "SchemaChecked":
			return withSchema(view, event.name, (row) => ({
				...row,
				state: "running",
				cells: [
					{ text: "" },
					{ text: event.change },
					...(event.blocked ? [outcomeCell("gate-failed")] : event.verdict === "drift" ? [outcomeCell("drift")] : []),
				],
			}));
		case "SchemaDone":
			return withSchema(view, event.report.name, () => schemaRow(event.report, cwd));
	}
};
