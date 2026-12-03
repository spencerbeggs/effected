// A run as plain lines, for everything that is not a person's terminal: a pipe or a task runner, a CI log, an agent.

import type { CoreStatusName, GlyphSet } from "@effected/cli-kit";
import { Fmt, GithubAnnotation, Status } from "@effected/cli-kit";
import { formatBytes, formatDelta, formatMs } from "./format.js";
import { layoutIssues } from "./issues.js";
import type { Group, Issue, Level, Row, RowState, RunView, SizeTotal, Verdict } from "./RunView.js";

/** How {@link renderLines} draws. */
export interface LinesOptions {
	readonly level: Level;
	/** `ci` adds log groups and prints each diagnostic as an annotation; `agent` rolls nothing up. */
	readonly mode: "plain" | "ci" | "agent";
	readonly glyphs: GlyphSet;
	/** One line per group, where the group allows it. */
	readonly compact: boolean;
}

const GAP = "  ";

/**
 * Text from outside the tool, made safe for one line: escape sequences and control characters removed, and a line
 * break turned into a space, so a diagnostic can neither repaint a terminal nor start a line of its own.
 */
export const oneLine = (text: string): string => Fmt.sanitize(text).replace(/[\r\n]+/g, " ");

const STATUS: Readonly<Record<RowState, CoreStatusName>> = {
	pending: "pending",
	running: "pending",
	done: "success",
	failed: "failure",
	skipped: "skip",
};

const TONE: Readonly<Record<Verdict["tone"], CoreStatusName>> = {
	success: "success",
	warning: "warning",
	error: "failure",
};

/** A status as the glyph set writes it: the kit's own mark, in its ASCII spelling for an ASCII set. */
export const markOf = (status: CoreStatusName, glyphs: GlyphSet): string => {
	const def = Status.core.def(status);
	return glyphs.kind === "ascii" ? def.ascii : def.glyph;
};

/** The mark of a row in a state. */
export const rowMark = (state: RowState, glyphs: GlyphSet): string => markOf(STATUS[state], glyphs);

/** The mark of a group: failed when a row failed, skipped when every row was, done otherwise. */
export const groupState = (group: Group): RowState =>
	group.rows.some((row) => row.state === "failed")
		? "failed"
		: group.rows.length > 0 && group.rows.every((row) => row.state === "skipped")
			? "skipped"
			: "done";

/** Rows as lines, each column but the last padded to its widest cell. */
export const alignColumns = (rows: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<string> => {
	const widths: Array<number> = [];
	for (const row of rows) {
		row.forEach((cell, index) => {
			widths[index] = Math.max(widths[index] ?? 0, Fmt.width(cell));
		});
	}
	return rows.map((row) =>
		row
			.map((cell, index) => (index === row.length - 1 ? cell : Fmt.pad(cell, widths[index] ?? 0)))
			.join(GAP)
			.trimEnd(),
	);
};

/** The cells of a total, laid under the last columns of rows that have `columns` cells, the delta after them. */
export const totalCells = (total: SizeTotal, columns: number): ReadonlyArray<string> => {
	const sizes = [
		...(total.files !== undefined ? [Fmt.plural(total.files, "file")] : []),
		formatBytes(total.bytes),
		...(total.gzip !== undefined ? [`gzip ${formatBytes(total.gzip)}`] : []),
	];
	const blank = Array.from({ length: Math.max(0, columns - sizes.length) }, () => "");
	return [...blank, ...sizes, ...(total.deltaBytes !== undefined ? [`(${formatDelta(total.deltaBytes)})`] : [])];
};

/** One line has no room for a file count. */
const withoutFiles = ({ files: _files, ...sizes }: SizeTotal): SizeTotal => sizes;

const rowCells = (row: Row): ReadonlyArray<string> => row.cells.map((cell) => oneLine(cell.text));

/** A row that is not in a titled group: `✓ meta  2.3s  3 files`. */
const topLevelLine = (row: Row, glyphs: GlyphSet): string =>
	[
		`${rowMark(row.state, glyphs)} ${oneLine(row.name)}`,
		...(row.ms !== undefined ? [formatMs(row.ms)] : []),
		...rowCells(row),
		...(row.reason !== undefined ? [oneLine(row.reason)] : []),
	].join(GAP);

/** A titled group on one line: `✓ node  js 412ms  dts 1.9s  84.2 kB  gzip 24.5 kB  (+1.3 kB)`. */
const inlineLine = (group: Group, title: string, glyphs: GlyphSet): string =>
	[
		`${rowMark(groupState(group), glyphs)} ${title}`,
		...group.rows
			.filter((row) => row.state !== "skipped")
			.map((row) =>
				row.state === "failed"
					? `${oneLine(row.name)} failed`
					: row.ms !== undefined
						? `${oneLine(row.name)} ${formatMs(row.ms)}`
						: oneLine(row.name),
			),
		...(group.total !== undefined ? totalCells(withoutFiles(group.total), 0) : []),
	].join(GAP);

/** A titled group as a line per row, aligned, with its total below. */
const tableLines = (group: Group, rows: ReadonlyArray<Row>, glyphs: GlyphSet): ReadonlyArray<string> => {
	const timed = rows.some((row) => row.ms !== undefined);
	const columns = Math.max(0, ...rows.map((row) => row.cells.length));
	const marks = rows.map((row) => rowMark(row.state, glyphs));
	const markWidth = Math.max(0, ...marks.map((mark) => Fmt.width(mark)));
	const table = rows.map((row, index) => [
		`${Fmt.pad(marks[index] ?? "", markWidth)} ${oneLine(row.name)}`,
		...(timed ? [row.ms !== undefined ? formatMs(row.ms) : ""] : []),
		...rowCells(row),
		...Array.from({ length: columns - row.cells.length }, () => ""),
		...(row.reason !== undefined ? [oneLine(row.reason)] : []),
	]);
	const total =
		group.total !== undefined
			? [[`${" ".repeat(markWidth)} total`, ...(timed ? [""] : []), ...totalCells(group.total, columns)]]
			: [];
	return alignColumns([...table, ...total]).map((line) => `${GAP}${line}`);
};

const groupLines = (group: Group, options: LinesOptions): ReadonlyArray<string> => {
	const { glyphs } = options;
	if (group.title === undefined) return group.rows.map((row) => topLevelLine(row, glyphs));
	const title = oneLine(group.title);
	if (!options.compact) return [title, ...tableLines(group, group.rows, glyphs)];
	if (group.list === undefined) return [inlineLine(group, title, glyphs)];
	const shown = group.rows.filter((row) => row.state !== "skipped");
	const skipped = group.rows.length - shown.length;
	return [
		skipped > 0 ? `${title}${GAP}(${skipped} ${oneLine(group.list.skippedNoun)})` : title,
		...tableLines(group, shown, glyphs),
	];
};

const locationOf = (issue: Issue): ReadonlyArray<string> =>
	issue.file === undefined
		? []
		: [[oneLine(issue.file), issue.line, issue.column].filter((part) => part !== undefined).join(":")];

/** `file:line:col  code  text`, leaving out what the diagnostic does not have. */
export const issueText = (issue: Issue): string =>
	[
		...locationOf(issue),
		...(issue.code !== undefined ? [oneLine(issue.code)] : []),
		oneLine(issue.text),
		...(issue.ciFatal === true ? ["[fails CI]"] : []),
	].join(GAP);

const annotationOf = (issue: Issue): string =>
	GithubAnnotation.format(
		{
			level: issue.level,
			...(issue.code !== undefined ? { title: oneLine(issue.code) } : {}),
			...(issue.file !== undefined ? { file: oneLine(issue.file) } : {}),
			...(issue.line !== undefined ? { line: issue.line } : {}),
			...(issue.column !== undefined ? { col: issue.column } : {}),
		},
		`${oneLine(issue.text)}${issue.ciFatal === true ? " [fails CI]" : ""}`,
	);

// A renderer turns a tab into one space, which flattens a tab-indented document.
const expandTabs = (text: string): string => text.replaceAll("\t", "  ");

const SIGN = { add: "+", remove: "-", context: " " } as const;

/** A document's diff in git's shape, whole: the header, a range row per hunk when there are several, the lines. */
export const diffLines = (path: string, diff: RunView["diffs"][number]["diff"]): ReadonlyArray<string> => [
	`@@ ${oneLine(path)} @@`,
	...diff.hunks.flatMap((hunk) => [
		...(diff.hunks.length > 1 ? [`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`] : []),
		...hunk.lines.flatMap((line) => [
			`${SIGN[line.kind]}${oneLine(expandTabs(line.text))}`,
			...(line.noNewline === true ? ["\\ No newline at end of file"] : []),
		]),
	]),
];

/** The last line: `⚠ built in 4.7s: 0 errors, 15 warnings (1 fails CI), 5 suppressed`. */
export const verdictText = (verdict: Verdict): string =>
	`${oneLine(verdict.label)}${verdict.wallMs !== undefined ? ` in ${formatMs(verdict.wallMs)}` : ""}${
		verdict.counts !== "" ? `: ${oneLine(verdict.counts)}` : ""
	}`;

/** The mark of a verdict. */
export const verdictMark = (verdict: Verdict, glyphs: GlyphSet): string => markOf(TONE[verdict.tone], glyphs);

/**
 * A run as plain lines.
 *
 * @remarks
 * The order is the header, the notices, the groups, the verbose blocks, the issues, a `first error:` line, the check
 * block, the hints, `Failed:` and the verdict, with no blank line between them. The quiet level prints no header,
 * group or block. Every string that came from a diagnostic, a path or a config is neutralized first. In `ci` mode a
 * line that is not one of this renderer's own workflow commands can never begin with one.
 *
 * @param view - the run
 * @param options - the level, the mode, the glyph set and whether groups are one line each
 */
export const renderLines = (view: RunView, options: LinesOptions): ReadonlyArray<string> => {
	const { level, mode, glyphs } = options;
	const ci = mode === "ci";
	const lines: Array<string> = [];
	// Text is data: in a CI log it must not open a workflow command, in either of the runner's two syntaxes.
	const out = (text: string): void => {
		lines.push(ci ? text.replace(/^(\s*):(?=:)/, "$1: ").replace(/^(\s*)##(?=\[)/, "$1## ") : text);
	};
	const command = (text: string): void => {
		lines.push(text);
	};
	const grouped = (title: string, body: ReadonlyArray<string>): void => {
		if (ci) command(`::group::${oneLine(title)}`);
		else out(oneLine(title));
		for (const line of body) out(line);
		if (ci) command("::endgroup::");
	};

	if (level !== "quiet") {
		out(
			[`${view.command} ${oneLine(view.subject)}`, ...(view.timestamp !== undefined ? [view.timestamp] : [])].join(GAP),
		);
	}
	for (const notice of view.notices) out(oneLine(notice));

	if (level !== "quiet") {
		for (const group of view.groups) for (const line of groupLines(group, options)) out(line);
		const blocks = level === "verbose" ? view.blocks : ci ? view.blocks.filter((block) => block.title === "files") : [];
		for (const block of blocks) {
			grouped(
				block.title,
				alignColumns(block.rows.map((row) => row.map((cell) => oneLine(cell.text)))).map((line) => `${GAP}${line}`),
			);
		}
		if (level === "verbose" && view.suppressed.length > 0) {
			grouped(
				`suppressed (${view.suppressed.length})`,
				view.suppressed.map((issue) => `${GAP}${oneLine(issue.source)}${GAP}${issueText(issue)}`),
			);
		}
		if (level === "verbose" || ci) {
			for (const { path, diff } of view.diffs) {
				if (ci) grouped(`diff ${path}`, diffLines(path, diff));
				else for (const line of diffLines(path, diff)) out(line);
			}
		}
	}

	const layout = layoutIssues(view.issues, { level, rollup: mode === "plain" });
	for (const issue of layout.lines) {
		if (ci) command(annotationOf(issue));
		else out(`${issue.level === "error" ? "error" : "warn"}${GAP}${issueText(issue)}`);
	}
	if (layout.api !== undefined) {
		if (ci) {
			for (const issue of layout.api.full) command(annotationOf(issue));
		} else {
			out(`api (${Fmt.plural(layout.api.total, "warning")})`);
			for (const issue of layout.api.full) out(`${GAP}${issueText(issue)}`);
			for (const entry of layout.api.rollup) {
				out(
					`${GAP}${[`${entry.count} x ${oneLine(entry.code)}`, ...(entry.file !== undefined ? [oneLine(entry.file)] : [])].join(GAP)}`,
				);
			}
			if (layout.api.rollup.length > 0) {
				const path = view.verdict.issuesPath;
				out(`${GAP}all ${layout.api.total}: ${path !== undefined ? `${oneLine(path)}, or ` : ""}--verbose`);
			}
		}
	}
	if (layout.otherWarnings > 0) out(Fmt.plural(layout.otherWarnings, "other warning"));
	if (layout.firstError !== undefined) out(`first error: ${issueText(layout.firstError)}`);

	if (view.check !== undefined && (level !== "quiet" || view.check.drift.length > 0)) {
		out("check");
		const drift = view.check.drift.map((entry) => [oneLine(entry.target), oneLine(entry.kind), oneLine(entry.path)]);
		for (const line of drift.length > 0 ? alignColumns(drift) : ["matches the committed build"]) out(`${GAP}${line}`);
	}
	for (const hint of view.hints) out(oneLine(hint));
	if (view.failure !== undefined) out(`Failed: ${oneLine(view.failure)}`);

	const path = view.verdict.issuesPath;
	out(
		`${verdictMark(view.verdict, glyphs)} ${verdictText(view.verdict)}${
			mode === "agent" && path !== undefined ? `${GAP}${oneLine(path)}` : ""
		}`,
	);
	return lines;
};
