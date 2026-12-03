// `action build` and its `--check` as a run view: the finished answer, and the same rows folded from progress.

import { Fmt } from "@effected/cli-kit";
import type { ActionRunProgress, ActionRunResult } from "@effected/engine/build";
import { formatBytes } from "../format.js";
import type { Cell, Group, Issue, Row, RunView, SizeTotal } from "../RunView.js";

const BUILD = "effected action build";
const commandOf = (check: boolean): string => (check ? `${BUILD} --check` : BUILD);

const MATCHES = "matches the committed build";

/** The first line of a message, trimmed: a failed load's message can carry a require stack. */
const firstLine = (text: string): string => text.trim().split(/\r\n|\r|\n/)[0] ?? "";

/** The last segment of a directory path, for a package that has no name to show. */
export const directoryName = (cwd: string): string =>
	cwd
		.split(/[\\/]/)
		.filter((part) => part !== "")
		.at(-1) ?? cwd;

const sizeCells = (bytes: number, gzip: number | undefined): ReadonlyArray<Cell> => [
	{ text: formatBytes(bytes) },
	...(gzip !== undefined ? [{ text: `gzip ${formatBytes(gzip)}` }] : []),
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
	/** `false` when validation was skipped, which the answer itself does not say. */
	readonly validate?: boolean;
}

/**
 * A finished action build, or check, as a view.
 *
 * @remarks
 * The groups are `validate`, a titled `action` group with a row per entry and a total, then `persist` or `check`.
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

	const validate: ReadonlyArray<Group> =
		options.validate === false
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
									id: stats?.entry ?? `entry ${index + 1}`,
									name: stats?.entry ?? `entry ${index + 1}`,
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
					text: issue.message,
					...(issue.file !== undefined
						? {
								file: issue.file.startsWith(`${cwd}/`) ? issue.file.slice(cwd.length + 1) : issue.file,
								link: { file: issue.file.startsWith("/") ? issue.file : `${cwd}/${issue.file}` },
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
		groups: [...validate, ...action, ...last],
		blocks: [],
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
 * The view after one progress event.
 *
 * @remarks
 * `Planned` creates the step rows and an empty `action` group, which `Entries` fills with pending rows. An entry's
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
				groups: view.groups.map((group) =>
					group.id === "action"
						? {
								...group,
								rows: event.entries.map((name) => ({ id: name, name, state: "pending" as const, cells: [] })),
							}
						: group,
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
			return withRow(view, "action", event.entry, (row, group) => {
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
