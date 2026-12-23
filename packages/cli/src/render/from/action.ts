// `action build` and its `--check` as a run view: the finished answer, and the same rows folded from progress.

import { Fmt } from "@effected/cli-kit";
import type { ActionRunProgress, ActionRunResult } from "@effected/engine/build";
import { formatBytes } from "../format.js";
import { directoryName, onDisk, shown } from "../paths.js";
import type { Block, Cell, Group, Issue, Row, RunView, SizeTotal } from "../RunView.js";

const BUILD = "effected action build";
const commandOf = (check: boolean): string => (check ? `${BUILD} --check` : BUILD);

const MATCHES = "matches the committed build";

/** The first line of a message, trimmed: a failed load's message can carry a require stack. */
const firstLine = (text: string): string => text.trim().split(/\r\n|\r|\n/)[0] ?? "";

const sizeCells = (bytes: number, gzip: number | undefined): ReadonlyArray<Cell> => [
	{ text: formatBytes(bytes), align: "right" },
	...(gzip !== undefined ? [{ text: `gzip ${formatBytes(gzip)}`, align: "right" as const }] : []),
];

const step = (id: string, state: Row["state"], cells: ReadonlyArray<Cell>): Group => ({
	id,
	rows: [{ id, name: id, state, cells }],
});

/** How {@link fromAction} reads an answer. */
export interface FromActionOptions {
	/** The package directory, which paths are linked under. */
	readonly cwd: string;
	/** Whether the run was a `--check`. */
	readonly check: boolean;
	/**
	 * `false` when validation was skipped. Read only when the answer predates its own `validated`, which says the same
	 * and wins.
	 */
	readonly validate?: boolean;
}

type ImportCheck = "passed" | "failed" | "skipped" | "incomplete";

/**
 * The `import check` step: one row summing every entry's load check, or none when no entry reports one (an answer
 * that predates it, or every entry failed to bundle). `failed` when any entry failed to load; `skipped` when the check
 * was off for every entry; an entry the check could only partly follow is counted as a warning.
 */
const importCheckStep = (outcomes: ReadonlyArray<ImportCheck>): ReadonlyArray<Group> => {
	if (outcomes.length === 0) return [];
	const count = (outcome: ImportCheck) => outcomes.filter((entry) => entry === outcome).length;
	const [passed, failed, skipped, incomplete] = [
		count("passed"),
		count("failed"),
		count("skipped"),
		count("incomplete"),
	];
	if (skipped === outcomes.length) return [step("import check", "skipped", [{ text: "off", tone: "muted" }])];
	return [
		step("import check", failed > 0 ? "failed" : "done", [
			...(passed > 0 ? [{ text: `${Fmt.plural(passed, "entry", "entries")} ${passed === 1 ? "loads" : "load"}` }] : []),
			...(failed > 0
				? [
						{
							text: `${Fmt.plural(failed, "entry", "entries")} ${failed === 1 ? "does" : "do"} not load`,
							tone: "error" as const,
						},
					]
				: []),
			...(incomplete > 0 ? [{ text: `${incomplete} stopped at a missing external`, tone: "warning" as const }] : []),
			...(skipped > 0 ? [{ text: `${skipped} skipped`, tone: "muted" as const }] : []),
		]),
	];
};

/**
 * A finished action build, or check, as a view.
 *
 * @remarks
 * The groups are `validate`, a titled `action` group with a row per entry and a total, `import check`, then
 * `persist` or `check`. The blocks, drawn at the verbose level, are the resolved config and the files the bundle step
 * wrote.
 * The total's delta is summed over the entries the last build also had, and left out when that is zero. A group with
 * a failed entry has no total. A failed entry carries no name in the answer, so its row is numbered and its reason is
 * the first line of its error. Under a check the outputs are not linked: they were built into a staging directory
 * that is gone. A check with no drift says so on its row and has no check block.
 *
 * @param answer - the engine's answer
 * @param options - the package directory, whether this was a check, and whether validation ran
 */
export const fromAction = (answer: ActionRunResult, options: FromActionOptions): RunView => {
	const { cwd, check } = options;
	const { validation, build, drift } = answer.result;
	const failedEntries = build.entries.filter((entry) => !entry.success);

	const validated = answer.result.validated ?? options.validate !== false;
	const validate: ReadonlyArray<Group> = !validated
		? []
		: [
				step("validate", validation.errors.length > 0 ? "failed" : "done", [
					{ text: "action.yml" },
					...(validation.errors.length > 0
						? [{ text: Fmt.plural(validation.errors.length, "error"), tone: "error" as const }]
						: []),
					...(validation.warnings.length > 0
						? [{ text: Fmt.plural(validation.warnings.length, "warning"), tone: "warning" as const }]
						: []),
				]),
			];

	const built = build.entries.flatMap((entry) => (entry.stats !== undefined ? [entry.stats] : []));
	const bytes = built.reduce((sum, stats) => sum + stats.size, 0);
	const compared = built.flatMap((stats) => {
		const before = answer.previous?.find((size) => size.group === stats.entry);
		return before !== undefined ? [stats.size - before.bytes] : [];
	});
	const delta = compared.reduce((sum, change) => sum + change, 0);
	const total: SizeTotal = {
		bytes,
		gzip: built.reduce((sum, stats) => sum + (stats.gzip ?? 0), 0),
		...(delta !== 0 ? { deltaBytes: delta } : {}),
	};
	const action: ReadonlyArray<Group> =
		build.entries.length === 0
			? []
			: [
					{
						id: "action",
						title: "action",
						rows: build.entries.map((entry, index): Row => {
							const { stats } = entry;
							if (!entry.success || stats === undefined) {
								return {
									id: entry.entry ?? stats?.entry ?? `entry ${index + 1}`,
									name: entry.entry ?? stats?.entry ?? `entry ${index + 1}`,
									state: "failed",
									cells: [],
									reason: firstLine(entry.error ?? "failed"),
								};
							}
							return {
								id: stats.entry,
								name: stats.entry,
								state: "done",
								ms: stats.duration,
								cells: [
									{ text: stats.outputPath, ...(check ? {} : { link: { file: `${cwd}/${stats.outputPath}` } }) },
									...sizeCells(stats.size, stats.gzip),
								],
							};
						}),
						...(failedEntries.length === 0 ? { total } : {}),
					},
				];

	const loadChecks = importCheckStep(
		build.entries.flatMap((entry) => (entry.importCheck !== undefined ? [entry.importCheck] : [])),
	);

	const last: ReadonlyArray<Group> =
		drift !== undefined
			? [
					step(
						"check",
						drift.length > 0 ? "failed" : "done",
						drift.length > 0
							? [
									{
										text: `${Fmt.plural(drift.length, "file")} ${drift.length === 1 ? "differs" : "differ"}`,
										tone: "error",
									},
								]
							: [{ text: MATCHES }],
					),
				]
			: answer.result.persisted
				? [step("persist", "done", [{ text: answer.result.persistedTo ?? "copied" }])]
				: [];

	const issues: ReadonlyArray<Issue> = [
		...(["error", "warning"] as const).flatMap((level) =>
			(level === "error" ? validation.errors : validation.warnings).map(
				(issue): Issue => ({
					level,
					source: "action",
					code: issue.code,
					// An allowed warning stays in the report, saying why it does not fail a strict build.
					text: issue.allowed !== undefined ? `${issue.message} (allowed: ${issue.allowed})` : issue.message,
					...(issue.file !== undefined
						? {
								file: shown(cwd, issue.file),
								link: { file: onDisk(cwd, issue.file) },
							}
						: {}),
				}),
			),
		),
		...build.entries.flatMap((entry) =>
			(entry.warnings ?? []).map(
				(warning): Issue => ({ level: "warning", source: "rolldown", text: firstLine(warning) }),
			),
		),
		...failedEntries.map(
			(entry): Issue => ({ level: "error", source: "action", text: firstLine(entry.error ?? "failed") }),
		),
	];

	const { config, files, strict } = answer.result;
	const list = (name: string, values: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<Cell>> =>
		values.length > 0 ? [[{ text: name }, { text: values.join(", ") }]] : [];
	const settings: ReadonlyArray<ReadonlyArray<Cell>> =
		config === undefined
			? []
			: [
					[{ text: "minify" }, { text: String(config.build.minify) }],
					[{ text: "sourceMap" }, { text: String(config.build.sourceMap) }],
					[{ text: "importCheck" }, { text: String(config.build.importCheck) }],
					...(strict !== undefined ? [[{ text: "strict" }, { text: String(strict) }]] : []),
					...list("externals", config.build.externals),
					...list("ignore", config.build.ignore),
				];
	const blocks: ReadonlyArray<Block> = [
		...(settings.length > 0 ? [{ title: "config", rows: settings }] : []),
		...(files !== undefined && files.length > 0
			? [
					{
						title: "files",
						rows: files.map(
							(file): ReadonlyArray<Cell> => [{ text: file, ...(check ? {} : { link: { file: `${cwd}/${file}` } }) }],
						),
					},
				]
			: []),
	];

	const errors = issues.filter((issue) => issue.level === "error").length;
	const warnings = issues.length - errors;
	const failed = answer.verdict === "failed";
	const drifted = drift !== undefined && drift.length > 0;
	const counts = `${Fmt.plural(errors, "error")}, ${Fmt.plural(warnings, "warning")}`;
	return {
		command: commandOf(check),
		subject: answer.package ?? directoryName(cwd),
		subjectLink: { file: `${cwd}/package.json` },
		...(answer.at !== undefined ? { timestamp: answer.at } : {}),
		notices: [],
		groups: [...validate, ...action, ...loadChecks, ...last],
		blocks,
		issues,
		suppressed: [],
		diffs: [],
		...(drifted ? { check: { drift } } : {}),
		hints: drifted ? [`rebuild and commit: ${BUILD}`] : [],
		verdict: {
			tone: failed ? "error" : warnings > 0 ? "warning" : "success",
			label: drifted
				? "check failed"
				: failed
					? "failed"
					: drift !== undefined
						? "check passed"
						: `built ${built.length} ${built.length === 1 ? "entry" : "entries"}`,
			...(answer.wallMs !== undefined ? { wallMs: answer.wallMs } : {}),
			counts: drifted
				? `${Fmt.plural(drift.length, "file")} ${drift.length === 1 ? "differs" : "differ"} from the committed build`
				: drift !== undefined && !failed && warnings === 0
					? ""
					: counts,
		},
	};
};

/** The view before the build has said anything: a header, and no row. */
export const initialAction = (subject: string, check: boolean): RunView => ({
	command: commandOf(check),
	subject,
	notices: [],
	groups: [],
	blocks: [],
	issues: [],
	suppressed: [],
	diffs: [],
	hints: [],
	verdict: { tone: "success", label: check ? "checking" : "building", counts: "" },
});

/** The view with one row of one group replaced, or the same view when it has no such row. */
const withRow = (view: RunView, groupId: string, rowId: string, change: (row: Row, group: Group) => Group): RunView => {
	const group = view.groups.find((entry) => entry.id === groupId);
	const row = group?.rows.find((entry) => entry.id === rowId);
	if (group === undefined || row === undefined) return view;
	return { ...view, groups: view.groups.map((entry) => (entry === group ? change(row, group) : entry)) };
};

const replaceRow = (group: Group, row: Row, next: Row): Group => ({
	...group,
	rows: group.rows.map((entry) => (entry === row ? next : entry)),
});

/**
 * The `import check` row after an entry's check: running once any entry has reported one, and failed from the first
 * entry that does not load. The finished answer's own summary replaces it.
 */
const withImportCheck = (view: RunView, outcome: ImportCheck | undefined): RunView =>
	outcome === undefined
		? view
		: withRow(view, "import check", "import check", (row, group) =>
				replaceRow(group, row, {
					...row,
					state: row.state === "failed" || outcome === "failed" ? "failed" : "running",
				}),
			);

/**
 * The view after one progress event.
 *
 * @remarks
 * `Planned` creates the step rows and an empty `action` group, which `Entries` fills with pending rows, adding a
 * pending `import check` row when it names any entry to check. An entry's
 * output is named `dist/<entry>.js`, as the bundler writes it. A failed entry takes the group's total away. An event
 * for a step or an entry the view does not have returns the same view, and so does `Done`.
 */
export const reduceAction = (view: RunView, event: ActionRunProgress): RunView => {
	switch (event._tag) {
		case "Planned":
			return {
				...view,
				groups: [
					...(event.steps.includes("validate") ? [step("validate", "pending", [{ text: "action.yml" }])] : []),
					{ id: "action", title: "action", rows: [] },
					...event.steps.filter((name) => name !== "validate").map((name) => step(name, "pending", [])),
				],
			};
		case "Entries":
			return {
				...view,
				groups: view.groups.flatMap((group) =>
					group.id === "action"
						? [
								{
									...group,
									rows: event.entries.map((name) => ({ id: name, name, state: "pending" as const, cells: [] })),
								},
								...((event.importChecked ?? []).length > 0 ? [step("import check", "pending", [])] : []),
							]
						: [group],
				),
			};
		case "StepStarted":
			return withRow(view, event.step, event.step, (row, group) =>
				replaceRow(group, row, { ...row, state: "running" }),
			);
		case "StepDone":
			return withRow(view, event.step, event.step, (row, group) =>
				replaceRow(group, row, {
					...row,
					state: event.ok ? "done" : "failed",
					cells:
						event.detail !== undefined
							? [{ text: event.detail }]
							: event.step === "check" && event.ok
								? [{ text: MATCHES }]
								: row.cells,
				}),
			);
		case "EntryStarted":
			return withRow(view, "action", event.entry, (row, group) => replaceRow(group, row, { ...row, state: "running" }));
		case "EntryDone":
			return withRow(withImportCheck(view, event.importCheck), "action", event.entry, (row, group) => {
				const { total: before, ...rest } = replaceRow(group, row, {
					...row,
					state: event.ok ? "done" : "failed",
					ms: event.ms,
					cells: event.ok ? [{ text: `dist/${event.entry}.js` }, ...sizeCells(event.bytes, event.gzip)] : [],
				});
				if (rest.rows.some((entry) => entry.state === "failed")) return rest;
				return {
					...rest,
					total: { bytes: (before?.bytes ?? 0) + event.bytes, gzip: (before?.gzip ?? 0) + event.gzip },
				};
			});
		case "Done":
			return view;
	}
};
