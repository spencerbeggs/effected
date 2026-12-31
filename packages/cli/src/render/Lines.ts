// A run as plain lines, for everything that is not a person's terminal: a pipe or a task runner, a CI log, an agent.

import type { CoreStatusName, GlyphSet, LinkTarget } from "@effected/cli-kit";
import { Fmt, GithubAnnotation, Status } from "@effected/cli-kit";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { formatBytes, formatDelta, formatMs } from "./format.js";
import { layoutIssues } from "./issues.js";
import type { Cell, Group, Issue, Level, Row, RowState, RunView, SizeTotal, Tone, Verdict } from "./RunView.js";

/** How {@link renderLines} draws. */
export interface LinesOptions {
	readonly level: Level;
	/** `ci` adds log groups and prints each diagnostic as an annotation; `agent` rolls nothing up. */
	readonly mode: "plain" | "ci" | "agent";
	readonly glyphs: GlyphSet;
	/** One line per group, where the group allows it. */
	readonly compact: boolean;
}

/** The space between two columns. */
export const GAP = "  ";

/**
 * Text from outside the tool, made safe for one line: escape sequences and control characters removed, and a line
 * break turned into a space, so a diagnostic can neither repaint a terminal nor start a line of its own.
 */
export const oneLine = (text: string): string => Fmt.sanitize(text).replace(/[\r\n]+/g, " ");

/** A child's output as lines to draw beneath a failure, each sanitized; none for no output. */
export const outputLines = (output: string | undefined): ReadonlyArray<string> =>
	output === undefined || output.trim() === "" ? [] : output.split(/\r\n|\r|\n/).map(oneLine);

/** The kit status a row state is drawn as. An unchanged row has none: its mark is the glyph set's own. */
export const STATUS: Readonly<Record<Exclude<RowState, "unchanged">, CoreStatusName>> = {
	pending: "pending",
	running: "pending",
	done: "success",
	failed: "failure",
	skipped: "skip",
};

/** The kit status a verdict's tone is drawn as. */
export const TONE: Readonly<Record<Verdict["tone"], CoreStatusName>> = {
	success: "success",
	warning: "warning",
	error: "failure",
};

/** The mark of a row in a state. */
export const rowMark = (state: RowState, glyphs: GlyphSet): string =>
	state === "unchanged" ? glyphs.unchanged : Status.core.glyph(STATUS[state], glyphs);

/** Whether a row is left out of a compact group: nothing was done for it. */
const isIdle = (row: Row): boolean => row.state === "skipped" || row.state === "unchanged";

/** The state of a group: failed when a row failed, unchanged or skipped when nothing was done for any, done otherwise. */
export const groupState = (group: Group): RowState =>
	group.rows.some((row) => row.state === "failed")
		? "failed"
		: group.rows.length > 0 && group.rows.every(isIdle)
			? group.rows.some((row) => row.state === "unchanged")
				? "unchanged"
				: "skipped"
			: "done";

const deltaText = (bytes: number): string => `(${formatDelta(bytes)})`;

/** The cells of a total, laid under the last columns of rows that have `columns` cells, the delta after them. */
export const totalCells = (total: SizeTotal, columns: number): ReadonlyArray<string> => {
	const sizes = [
		...(total.files !== undefined ? [Fmt.plural(total.files, "file")] : []),
		formatBytes(total.bytes),
		...(total.gzip !== undefined ? [`gzip ${formatBytes(total.gzip)}`] : []),
	];
	const blank = Array.from({ length: Math.max(0, columns - sizes.length) }, () => "");
	return [...blank, ...sizes, ...(total.deltaBytes !== undefined ? [deltaText(total.deltaBytes)] : [])];
};

/** One line has no room for a file count. */
const withoutFiles = ({ files: _files, ...sizes }: SizeTotal): SizeTotal => sizes;

/** One run of text in a laid-out line, with the spaces around it. */
export interface Piece {
	readonly text: string;
	/** The spaces before it, which put a right-aligned cell at the end of its column. */
	readonly lead?: number;
	readonly pad: number;
	readonly tone?: Tone;
	readonly link?: LinkTarget;
}

/** One line of a group, laid out: every renderer draws the same columns from it. */
export interface LaidLine {
	readonly indent: string;
	/** The row's or the group's state; `blank` keeps a total under the names of the rows above it. */
	readonly mark?: RowState | "blank";
	readonly pieces: ReadonlyArray<Piece>;
}

type Loose = Omit<Piece, "pad" | "lead"> & Pick<Cell, "align">;

const loose = (text: string): Loose => ({ text: oneLine(text) });

const cellPieces = (cells: ReadonlyArray<Cell>): ReadonlyArray<Loose> =>
	cells.map((cell) => ({
		text: oneLine(cell.text),
		...(cell.tone !== undefined ? { tone: cell.tone } : {}),
		...(cell.link !== undefined ? { link: cell.link } : {}),
		...(cell.align !== undefined ? { align: cell.align } : {}),
	}));

/** Pieces a fixed gap apart. */
const spaced = (pieces: ReadonlyArray<Loose>): ReadonlyArray<Piece> =>
	pieces.map(({ align: _align, ...piece }, index) => ({ ...piece, pad: index === pieces.length - 1 ? 0 : GAP.length }));

/** Rows of pieces, each column as wide as its widest cell; nothing pads the end of a line. */
const aligned = (rows: ReadonlyArray<ReadonlyArray<Loose>>): ReadonlyArray<ReadonlyArray<Piece>> => {
	const widths: Array<number> = [];
	for (const row of rows) {
		row.forEach((piece, index) => {
			widths[index] = Math.max(widths[index] ?? 0, Fmt.width(piece.text));
		});
	}
	return rows.map((row) =>
		row.map(({ align, ...piece }, index) => {
			const spare = (widths[index] ?? 0) - Fmt.width(piece.text);
			// An empty cell has nothing to push right, and its spaces must stay the kind a line's end drops.
			const lead = align === "right" && piece.text !== "" ? spare : 0;
			return {
				...piece,
				...(lead > 0 ? { lead } : {}),
				pad: index === row.length - 1 ? 0 : spare - lead + GAP.length,
			};
		}),
	);
};

const pieceText = (piece: Piece): string => `${" ".repeat(piece.lead ?? 0)}${piece.text}${" ".repeat(piece.pad)}`;

/** Rows of cells as aligned lines. */
export const alignColumns = (rows: ReadonlyArray<ReadonlyArray<Cell>>): ReadonlyArray<string> =>
	aligned(rows.map((cells) => cellPieces(cells))).map((pieces) => pieces.map(pieceText).join("").trimEnd());

/** A check's drift as aligned lines. */
export const driftLines = (drift: NonNullable<RunView["check"]>["drift"]): ReadonlyArray<string> =>
	alignColumns(drift.map(({ target, kind, path }) => [{ text: target }, { text: kind }, { text: path }]));

/** A row that is not in a titled group: `✓ meta  2.3s  3 files`. */
const topLevelLine = (row: Row): LaidLine => ({
	indent: "",
	mark: row.state,
	pieces: spaced([
		loose(row.name),
		...(row.ms !== undefined ? [loose(formatMs(row.ms))] : []),
		...cellPieces(row.cells),
		...(row.reason !== undefined ? [loose(row.reason)] : []),
	]),
});

/** A titled group on one line: `✓ node  js 412ms  dts 1.9s  84.2 kB  gzip 24.5 kB  (+1.3 kB)`. */
const inlineLine = (group: Group, title: string): LaidLine => ({
	indent: "",
	mark: groupState(group),
	pieces: spaced([
		{ text: title },
		...group.rows
			.filter((row) => !isIdle(row))
			.map((row) =>
				loose(
					row.state === "failed"
						? `${row.name} failed`
						: row.ms !== undefined
							? `${row.name} ${formatMs(row.ms)}`
							: row.name,
				),
			),
		...(group.total !== undefined ? totalCells(withoutFiles(group.total), 0).map((text) => ({ text })) : []),
	]),
});

/** A titled group as a line per row, aligned, with its total below. */
const tableLines = (group: Group, rows: ReadonlyArray<Row>): ReadonlyArray<LaidLine> => {
	const timed = rows.some((row) => row.ms !== undefined);
	const columns = Math.max(0, ...rows.map((row) => row.cells.length));
	const table: ReadonlyArray<ReadonlyArray<Loose>> = rows.map((row) => [
		loose(row.name),
		...(timed ? [{ text: row.ms !== undefined ? formatMs(row.ms) : "", align: "right" as const }] : []),
		...cellPieces(row.cells),
		...Array.from({ length: columns - row.cells.length }, () => ({ text: "" })),
		...(row.reason !== undefined ? [loose(row.reason)] : []),
	]);
	const { deltaBytes, ...sizes } = group.total ?? ({ bytes: 0 } as SizeTotal);
	const total: ReadonlyArray<ReadonlyArray<Loose>> =
		group.total !== undefined
			? [
					[
						{ text: "total" },
						...(timed ? [{ text: "" }] : []),
						...totalCells(sizes, columns).map((text): Loose => ({ text, align: "right" })),
						...(deltaBytes !== undefined ? [{ text: deltaText(deltaBytes) }] : []),
					],
				]
			: [];
	return aligned([...table, ...total]).map((pieces, index) => ({
		indent: GAP,
		mark: rows[index]?.state ?? "blank",
		pieces,
	}));
};

/**
 * A group as laid-out lines: top-level rows one line each, a titled group on one line when `compact` (or, with
 * `list`, a title and its changed rows), and otherwise a title, a line per row and the total.
 */
export const layoutGroup = (group: Group, compact: boolean): ReadonlyArray<LaidLine> => {
	if (group.title === undefined) return group.rows.map(topLevelLine);
	const title = oneLine(group.title);
	const heading = (text: string): LaidLine => ({ indent: "", pieces: [{ text, pad: 0 }] });
	if (!compact) return [heading(title), ...tableLines(group, group.rows)];
	if (group.list === undefined) return [inlineLine(group, title)];
	const shown = group.rows.filter((row) => !isIdle(row));
	const skipped = group.rows.length - shown.length;
	return [
		heading(skipped > 0 ? `${title}${GAP}(${skipped} ${oneLine(group.list.skippedNoun)})` : title),
		...tableLines(group, shown),
	];
};

const groupLines = (group: Group, options: LinesOptions): ReadonlyArray<string> => {
	const laid = layoutGroup(group, options.compact);
	const marks = laid.map((line) =>
		line.mark === undefined || line.mark === "blank" ? "" : rowMark(line.mark, options.glyphs),
	);
	const markWidth = Math.max(0, ...marks.map((mark) => Fmt.width(mark)));
	return laid.map((line, index) =>
		`${line.indent}${line.mark === undefined ? "" : `${Fmt.pad(marks[index] ?? "", markWidth)} `}${line.pieces
			.map(pieceText)
			.join("")}`.trimEnd(),
	);
};

/** `file:line:col`, in an array that is empty when the diagnostic names no file. */
export const locationOf = (issue: Issue): ReadonlyArray<string> =>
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

// The runner reads a relative `file=` against the repository root, and the shown path is relative to the package: the
// annotation names the file on disk, which the runner rebases onto its workspace.
const annotatedFile = (issue: Issue): string | undefined =>
	issue.link !== undefined && "file" in issue.link ? issue.link.file : undefined;

const annotationOf = (issue: Issue): string =>
	GithubAnnotation.format(
		{
			level: issue.level,
			...(issue.code !== undefined ? { title: oneLine(issue.code) } : {}),
			...(issue.file !== undefined ? { file: oneLine(annotatedFile(issue) ?? issue.file) } : {}),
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
export const verdictMark = (verdict: Verdict, glyphs: GlyphSet): string =>
	Status.core.glyph(TONE[verdict.tone], glyphs);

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
	// Text is data: in a CI log it must not open a workflow command, in either of the runner's two syntaxes, anywhere
	// in the line. The kit's neutralizer is the one rule for that.
	const out = (text: string): void => {
		lines.push(ci ? CommandNeutralizer.text(text) : text);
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
		const blocks = level === "verbose" ? view.blocks : ci ? view.blocks.filter((block) => block.ci === true) : [];
		for (const block of blocks) {
			grouped(
				block.title,
				alignColumns(block.rows).map((line) => `${GAP}${line}`),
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
					`${GAP}${[`${entry.count} ${glyphs.count} ${oneLine(entry.code)}`, ...(entry.file !== undefined ? [oneLine(entry.file)] : [])].join(GAP)}`,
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
		const { drift } = view.check;
		for (const line of drift.length > 0 ? driftLines(drift) : ["matches the committed build"]) out(`${GAP}${line}`);
	}
	for (const hint of view.hints) out(oneLine(hint));
	if (view.failure !== undefined) out(`Failed: ${oneLine(view.failure)}`);
	for (const line of outputLines(view.failureOutput)) out(`${GAP}${line}`);

	const path = view.verdict.issuesPath;
	out(
		`${verdictMark(view.verdict, glyphs)} ${verdictText(view.verdict)}${
			mode === "agent" && path !== undefined ? `${GAP}${oneLine(path)}` : ""
		}`,
	);
	return lines;
};
