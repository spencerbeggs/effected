// `package build` as a run view: the finished result, and the same rows folded from progress while it runs.

import { Fmt } from "@effected/cli-kit";
import type { BuildIssues, BuildProgress, BuildRunResult } from "@effected/engine/build";
import { Option } from "effect";
import { formatBytes } from "../format.js";
import type { Block, Cell, Group, Issue, Row, RunView, SizeTotal } from "../RunView.js";

const COMMAND = "effected package build";

/** The id and name of the meta pass's row and group. The bundler reports the pass under the empty group id. */
const META = "meta";
const META_GROUP_ID = "";

type Diagnostic = BuildIssues["errors"][number];

const sizeCells = (files: number, bytes: number, gzip: number): ReadonlyArray<Cell> => [
	{ text: Fmt.plural(files, "file") },
	{ text: formatBytes(bytes) },
	{ text: `gzip ${formatBytes(gzip)}` },
];

/**
 * The documentation page of an API Extractor message id, or `undefined`.
 *
 * @remarks
 * Only `ae-` ids have one. TSDoc publishes no page per `tsdoc-` id, so those are not linked. The id goes into a URL,
 * so anything but lowercase letters, digits and hyphens is refused.
 */
export const apiCodeUrl = (code: string): string | undefined =>
	/^ae-[a-z0-9-]+$/.test(code) ? `https://api-extractor.com/pages/messages/${code}/` : undefined;

/** A path under `cwd` as the report shows it, and any other path as it is. */
const shown = (cwd: string, file: string): string => (file.startsWith(`${cwd}/`) ? file.slice(cwd.length + 1) : file);

/** Where a path is on disk: itself when absolute, and under `cwd` otherwise. */
const onDisk = (cwd: string, file: string): string =>
	file.startsWith("/") || /^[A-Za-z]:[\\/]/.test(file) ? file : `${cwd}/${file}`;

const issueOf = (cwd: string, level: Issue["level"], diagnostic: Diagnostic): Issue => {
	const url = diagnostic.code !== undefined ? apiCodeUrl(diagnostic.code) : undefined;
	return {
		level,
		source: diagnostic.source,
		text: diagnostic.text,
		...(diagnostic.code !== undefined ? { code: diagnostic.code } : {}),
		...(url !== undefined ? { codeUrl: url } : {}),
		...(diagnostic.file !== undefined
			? {
					file: shown(cwd, diagnostic.file),
					link: {
						file: onDisk(cwd, diagnostic.file),
						...(diagnostic.line !== undefined ? { line: diagnostic.line } : {}),
						...(diagnostic.column !== undefined ? { col: diagnostic.column } : {}),
					},
				}
			: {}),
		...(diagnostic.line !== undefined ? { line: diagnostic.line } : {}),
		...(diagnostic.column !== undefined ? { column: diagnostic.column } : {}),
		...(diagnostic.ciFatal === true ? { ciFatal: true } : {}),
	};
};

const countsOf = (issues: BuildIssues): string => {
	const fatal = issues.warnings.filter((warning) => warning.ciFatal === true).length;
	return [
		Fmt.plural(issues.errors.length, "error"),
		`${Fmt.plural(issues.warnings.length, "warning")}${fatal > 0 ? ` (${fatal} ${fatal === 1 ? "fails" : "fail"} CI)` : ""}`,
		`${issues.suppressed.length} suppressed`,
	].join(", ");
};

/**
 * A finished package build as a view.
 *
 * @remarks
 * One titled group per target group with a row per pass and a total, whose delta is against `previous` for the same
 * group and is left out when it is zero. A group with a failed pass has no total. The meta pass is a top-level row:
 * its files are counted and stay out of every total. The blocks, drawn at the verbose level, are the config and the
 * files of each group.
 *
 * @param result - the engine's result
 * @param options - `cwd`, the package directory, which paths are shown relative to and linked under
 */
export const fromPackage = (result: BuildRunResult, options: { readonly cwd: string }): RunView => {
	const { cwd } = options;
	const { issues, report } = result;
	const dist = `dist/${issues.target}`;

	const groups: ReadonlyArray<Group> = report.targetGroups.map((group) => {
		const failed = group.passes.some((pass) => pass.ok === false);
		const files = group.passes.flatMap((pass) => pass.files);
		const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
		const before = result.previous?.find((size) => size.group === group.id);
		const delta = before !== undefined ? bytes - before.bytes : 0;
		const total: SizeTotal = {
			files: files.length,
			bytes,
			gzip: files.reduce((sum, file) => sum + (file.gzip ?? 0), 0),
			...(delta !== 0 ? { deltaBytes: delta } : {}),
		};
		return {
			id: group.id,
			title: group.id,
			rows: group.passes.map(
				(pass): Row => ({
					id: `${group.id}/${pass.id}`,
					name: pass.id,
					state: pass.ok === false ? "failed" : "done",
					ms: pass.ms,
					cells:
						pass.ok === false
							? []
							: sizeCells(
									pass.files.length,
									pass.files.reduce((sum, file) => sum + file.bytes, 0),
									pass.files.reduce((sum, file) => sum + (file.gzip ?? 0), 0),
								),
				}),
			),
			...(!failed && group.passes.length > 0 ? { total } : {}),
		};
	});

	const meta: ReadonlyArray<Group> =
		report.meta !== undefined
			? [
					{
						id: META,
						rows: [
							{
								id: META,
								name: META,
								state: report.meta.ok === false ? "failed" : "done",
								ms: report.meta.ms,
								cells: report.meta.ok === false ? [] : [{ text: Fmt.plural(report.meta.files.length, "file") }],
							},
						],
					},
				]
			: [];

	const { sources, formats, bundled, external } = result.config;
	const list = (name: string, values: ReadonlyArray<string> | undefined): ReadonlyArray<ReadonlyArray<Cell>> =>
		values !== undefined && values.length > 0 ? [[{ text: name }, { text: values.join(", ") }]] : [];
	const source = (name: string, file: string | undefined): ReadonlyArray<ReadonlyArray<Cell>> =>
		file !== undefined ? [[{ text: name }, { text: shown(cwd, file), link: { file } }]] : [];
	const config: ReadonlyArray<ReadonlyArray<Cell>> = [
		...source("root", sources.root),
		...source("package", sources.package),
		...list("formats", formats),
		...list("bundled", bundled),
		...list("external", external),
	];
	const blocks: ReadonlyArray<Block> = [
		...(config.length > 0 ? [{ title: "config", rows: config }] : []),
		...report.targetGroups
			.filter((group) => group.passes.some((pass) => pass.files.length > 0))
			.map((group) => ({
				title: `${group.id} files`,
				ci: true,
				rows: group.passes.flatMap((pass) =>
					pass.files.map(
						(file): ReadonlyArray<Cell> => [
							{ text: pass.id },
							{ text: file.path, link: { file: `${cwd}/${dist}/${group.id}/pkg/${file.path}` } },
							{ text: formatBytes(file.bytes) },
							...(file.gzip !== undefined ? [{ text: `gzip ${formatBytes(file.gzip)}` }] : []),
						],
					),
				),
			})),
	];

	const failed = result.verdict === "failed";
	return {
		command: COMMAND,
		subject: result.package,
		subjectLink: { file: `${cwd}/package.json` },
		timestamp: issues.generatedAt,
		notices: [],
		groups: [...groups, ...meta],
		blocks,
		issues: [
			...issues.errors.map((diagnostic) => issueOf(cwd, "error", diagnostic)),
			...issues.warnings.map((diagnostic) => issueOf(cwd, "warning", diagnostic)),
		],
		suppressed: issues.suppressed.map((diagnostic) => issueOf(cwd, "warning", diagnostic)),
		diffs: [],
		hints: [],
		...(issues.failure !== undefined ? { failure: issues.failure.message } : {}),
		verdict: {
			tone: failed ? "error" : issues.warnings.length > 0 ? "warning" : "success",
			label: failed ? "failed" : "built",
			...(result.wallMs !== undefined ? { wallMs: result.wallMs } : {}),
			counts: countsOf(issues),
			issuesPath: `${dist}/issues.json`,
		},
	};
};

/** The view before the build has said anything: a header, and no row. */
export const initialPackage = (subject: string): RunView => ({
	command: COMMAND,
	subject,
	notices: [],
	groups: [],
	blocks: [],
	issues: [],
	suppressed: [],
	diffs: [],
	hints: [],
	verdict: { tone: "success", label: "building", counts: "" },
});

const groupIdOf = (group: string): string => (group === META_GROUP_ID ? META : group);
const rowIdOf = (group: string, pass: string): string => (group === META_GROUP_ID ? META : `${group}/${pass}`);

/** The view with one row replaced, or the same view when it has no such row. */
const withRow = (view: RunView, group: string, pass: string, change: (row: Row, group: Group) => Group): RunView => {
	const groupId = groupIdOf(group);
	const rowId = rowIdOf(group, pass);
	const target = view.groups.find((entry) => entry.id === groupId);
	const row = target?.rows.find((entry) => entry.id === rowId);
	if (target === undefined || row === undefined) return view;
	return { ...view, groups: view.groups.map((entry) => (entry === target ? change(row, target) : entry)) };
};

const replaceRow = (group: Group, row: Row, next: Row): Group => ({
	...group,
	rows: group.rows.map((entry) => (entry === row ? next : entry)),
});

/**
 * The view after one progress event.
 *
 * @remarks
 * `Planned` creates every row as pending, `PassStarted` sets one running and `PassDone` settles it, adding its sizes
 * to its group's total. A failed pass takes the group's total away. An event for a group or pass the view does not
 * have returns the same view. `Started` names the package and `Waiting` adds the lock notice.
 */
export const reducePackage = (view: RunView, event: BuildProgress): RunView => {
	switch (event._tag) {
		case "Started":
			return { ...view, subject: event.package };
		case "Waiting":
			return {
				...view,
				notices: [
					...view.notices,
					Option.match(event.holder, {
						onNone: () => `waiting for another build of this package (${event.lockPath})`,
						onSome: (holder) =>
							`waiting for another build of this package: process ${holder.pid}, building ${holder.cwd} since ${holder.startedAt} (${event.lockPath})`,
					}),
				],
			};
		case "Planned":
			return {
				...view,
				groups: [
					...event.groups.map(
						(group): Group => ({
							id: group.id,
							title: group.id,
							rows: group.passes.map((pass) => ({
								id: `${group.id}/${pass}`,
								name: pass,
								state: "pending",
								cells: [],
							})),
						}),
					),
					...(event.meta ? [{ id: META, rows: [{ id: META, name: META, state: "pending" as const, cells: [] }] }] : []),
				],
			};
		case "PassStarted":
			return withRow(view, event.group, event.pass, (row, group) =>
				replaceRow(group, row, { ...row, state: "running" }),
			);
		case "PassDone":
			return withRow(view, event.group, event.pass, (row, group) => {
				const meta = event.group === META_GROUP_ID;
				const next: Row = {
					...row,
					state: event.ok ? "done" : "failed",
					ms: event.ms,
					cells: !event.ok
						? []
						: meta
							? [{ text: Fmt.plural(event.files, "file") }]
							: sizeCells(event.files, event.bytes, event.gzip),
				};
				const { total: before, ...rest } = replaceRow(group, row, next);
				const broken = rest.rows.some((entry) => entry.state === "failed");
				if (meta || broken) return rest;
				return {
					...rest,
					total: {
						files: (before?.files ?? 0) + event.files,
						bytes: (before?.bytes ?? 0) + event.bytes,
						gzip: (before?.gzip ?? 0) + event.gzip,
					},
				};
			});
		case "Done":
			return view;
	}
};
