import type { Inline, LinkTarget } from "../Doc.js";
import type { EscapePolicy, InvisiblePolicy, SanitizeOptions, SpacePolicy } from "../Fmt.js";
import { sanitize, sanitizeRevealed } from "../Fmt.js";
import type { RenderContext } from "../Render.js";
import type { Style, TokenName } from "../Token.js";
import { displayWidth, graphemes } from "./displayWidth.js";

/**
 * A run of text with one style and one link: the unit a renderer lays out.
 *
 * @remarks
 * `text` is plain: flattening removes any escape sequence it carried. Spans that came from one `Link` inline share
 * the same `link` object, which is how painting wraps them in a single hyperlink.
 *
 * @internal
 */
export interface Span {
	/** The plain text. */
	readonly text: string;
	/** The token or style it is painted with. */
	readonly token?: TokenName | Style;
	/** The link it belongs to. */
	readonly link?: LinkTarget;
	/**
	 * It came from a `Code` inline. A renderer adds its own code markers, and `truncateSpans` reads the flag too:
	 * an ellipsis after a code span is plain text beside it, not inside it.
	 */
	readonly code?: true;
	/** The `suffix` option of the link it belongs to, when the `Link` set one. */
	readonly suffix?: boolean;
	/** It came from a `StatusMark`: a glyph, which `Counts` with `paint: "glyph"` keeps painted. */
	readonly glyph?: true;
	/** It came from inside a `Strong`: bold in `ansi`, `**` in markdown. */
	readonly strong?: true;
	/** It came from inside an `Emphasis`: italic in `ansi`, `_` in markdown. */
	readonly em?: true;
	/**
	 * Whitespace kept at the end of a line, never trimmed: the indent of a blank line inside a compact list item, so
	 * the item's lines read as one indented block (a test runner's diff has blank lines).
	 */
	readonly hold?: true;
	/**
	 * It is one reveal marker, `<U+202E>`, standing for a character the text held. It is never cut or wrapped inside,
	 * `ansi` paints it bold over its `warning` token, and an ellipsis after it is plain text beside it.
	 */
	readonly marker?: true;
}

/**
 * The three choices, each resolved: what {@link treatmentOf} returns.
 *
 * @internal
 */
export interface Treatment {
	readonly invisible: InvisiblePolicy;
	readonly escapes: EscapePolicy;
	readonly spaces: SpacePolicy;
}

/**
 * The treatment for one node: each choice the node's own, else the context's, else the default. The default of
 * `invisible` is `"remove"` for prose and `"reveal"` for a diff; a diff that reveals also reveals space
 * look-alikes; escapes are removed unless something says otherwise.
 *
 * @internal
 */
export const treatmentOf = (ctx: RenderContext, own?: SanitizeOptions, diff = false): Treatment => {
	const invisible = own?.invisible ?? ctx.invisible ?? (diff ? "reveal" : "remove");
	return {
		invisible,
		escapes: own?.escapes ?? ctx.escapes ?? "remove",
		spaces: own?.spaces ?? ctx.spaces ?? (diff && invisible === "reveal" ? "reveal" : "keep"),
	};
};

/** Whether a treatment can write a marker at all: without one, sanitised text is one span. */
export const marks = (treatment: Treatment): boolean =>
	treatment.invisible === "reveal" || treatment.escapes === "reveal" || treatment.spaces === "reveal";

/**
 * Text sanitised under a treatment, as spans: one span when nothing is revealed, and otherwise the kept text and
 * each marker apart, a marker painted `warning` whatever `token` the text has.
 *
 * @internal
 */
export const cleanSpans = (text: string, treatment: Treatment, token?: TokenName | Style): ReadonlyArray<Span> => {
	const plain = (value: string): Span => (token === undefined ? { text: value } : { text: value, token });
	if (!marks(treatment)) return [plain(sanitize(text, treatment))];
	return sanitizeRevealed(text, treatment).map((piece) =>
		piece.codePoint === undefined ? plain(piece.text) : { text: piece.text, token: "warning", marker: true },
	);
};

const pathSeparator = (ctx: RenderContext): string =>
	ctx.audience === "agent" ? ctx.glyphs.pathSeparator.agent : ` ${ctx.glyphs.pathSeparator.human} `;

/** A link target is sanitized like content, and loses its line breaks, which no URL or path holds. */
// Line breaks go first: a target holds none, and a carriage return left alone would be sanitised to a space.
const safeTargetText = (text: string): string => sanitize(text.replace(/[\r\n]/g, ""));

const safeTarget = (target: LinkTarget): LinkTarget =>
	"url" in target
		? { url: safeTargetText(target.url) }
		: {
				...target,
				file: safeTargetText(target.file),
				...(target.base === undefined ? {} : { base: safeTargetText(target.base) }),
			};

const spansOf = (inline: Inline, ctx: RenderContext): ReadonlyArray<Span> => {
	switch (inline._tag) {
		case "Text":
			return cleanSpans(inline.value, treatmentOf(ctx, inline), inline.token);
		case "Code":
			// One span whatever the treatment: a renderer puts its code markers around the span, so a marker inside
			// code is part of the code's text.
			return [{ text: sanitize(inline.value, treatmentOf(ctx, inline)), code: true }];
		case "Link": {
			// Links do not nest: the outer target wins over one inside the label. The target is sanitized like content,
			// since a control character in a URL ends an OSC 8 early; one copy is shared by every span of the link.
			const link = safeTarget(inline.target);
			const suffix = inline.suffix === undefined ? {} : { suffix: inline.suffix };
			return inline.label.flatMap((part) => spansOf(part, ctx)).map((span) => ({ ...span, link, ...suffix }));
		}
		case "StatusMark":
			return [
				{
					text: sanitize(ctx.glyphs.kind === "ascii" ? inline.def.ascii : inline.def.glyph),
					token: inline.def.token,
					glyph: true,
				},
			];
		case "Path":
			return [
				{
					text: inline.segments.map((segment) => sanitize(segment, treatmentOf(ctx, inline))).join(pathSeparator(ctx)),
				},
			];
		case "Strong":
			return inline.content.flatMap((part) => spansOf(part, ctx)).map((span) => ({ ...span, strong: true as const }));
		case "Emphasis":
			return inline.content.flatMap((part) => spansOf(part, ctx)).map((span) => ({ ...span, em: true as const }));
		case "File":
			return [
				{
					text: sanitize(ctx.displayPath(inline.path).replace(/[\r\n]/g, ""), treatmentOf(ctx, inline)),
				},
			];
	}
};

/**
 * Flatten inline nodes into spans.
 *
 * @remarks
 * A `Path` becomes its segments joined by the audience's separator (`›` with spaces around it for a person, ` > `
 * for an agent), a `StatusMark` its glyph from the context's glyph set painted with the definition's token, and a
 * `Code` its text with `code` set. Escape sequences in content and in link targets are removed and empty spans
 * dropped.
 *
 * @internal
 */
export const flatten = (inlines: ReadonlyArray<Inline>, ctx: RenderContext): ReadonlyArray<Span> =>
	inlines.flatMap((inline) => spansOf(inline, ctx)).filter((span) => span.text !== "");

/**
 * The display width of spans in terminal columns.
 *
 * @remarks
 * Graphemes are measured within a span, deliberately: a cluster split across two spans (the two halves of a flag,
 * a joiner and the next emoji) counts as two characters, as it is laid out. Content does not split a cluster unless
 * the caller does.
 *
 * @internal
 */
export const widthOf = (spans: ReadonlyArray<Span>): number =>
	spans.reduce((sum, span) => sum + displayWidth(span.text), 0);

/** One grapheme with its width and the span it came from. */
interface Cell {
	readonly grapheme: string;
	readonly width: number;
	readonly span: Span;
}

const cellsOf = (spans: ReadonlyArray<Span>): ReadonlyArray<Cell> =>
	spans.flatMap((span) =>
		// A reveal marker is one cell: it is kept whole or dropped whole, never cut to `<U+20`.
		span.marker === true
			? [{ grapheme: span.text, width: displayWidth(span.text), span }]
			: graphemes(span.text).map((grapheme) => ({ grapheme, width: displayWidth(grapheme), span })),
	);

/** Rebuild spans from cells, merging a run that came from the same span. */
const spansFromCells = (cells: ReadonlyArray<Cell>): ReadonlyArray<Span> => {
	const out: Array<Span> = [];
	let current: Cell["span"] | undefined;
	for (const cell of cells) {
		if (cell.span === current) {
			const last = out[out.length - 1] as Span;
			out[out.length - 1] = { ...last, text: last.text + cell.grapheme };
		} else {
			current = cell.span;
			out.push({ ...cell.span, text: cell.grapheme });
		}
	}
	return out;
};

/**
 * Cut spans to at most `width` columns, marking the cut with `ellipsis`.
 *
 * @remarks
 * Cuts on grapheme boundaries and before any painting, so a colour or hyperlink is never cut in half: the kept
 * text keeps its span's token and link, and the marker joins the last kept span (or follows a `Code` span as plain
 * text under the same link). When nothing but the marker fits, it takes the first span's token and link, as it
 * stands for the whole label. Spans that already fit are returned as they are. An ellipsis that cannot fit is
 * omitted, and a `width` of 0 or less gives no spans.
 *
 * @internal
 */
export const truncateSpans = (spans: ReadonlyArray<Span>, width: number, ellipsis: string): ReadonlyArray<Span> => {
	const limit = Number.isNaN(width) ? 0 : Math.floor(width);
	if (limit <= 0) return [];
	if (widthOf(spans) <= limit) return spans;

	const ellipsisWidth = displayWidth(ellipsis);
	const useEllipsis = ellipsis !== "" && ellipsisWidth <= limit;
	const budget = useEllipsis ? limit - ellipsisWidth : limit;

	const kept: Array<Cell> = [];
	let used = 0;
	for (const cell of cellsOf(spans)) {
		if (used + cell.width > budget) break;
		kept.push(cell);
		used += cell.width;
	}
	const out = spansFromCells(kept);
	if (!useEllipsis) return out;

	const last = out[out.length - 1];
	if (last === undefined) {
		// Nothing but the marker fits: it stands for the whole label, so it keeps the first span's style and link.
		const first = spans[0] as Span;
		return [
			{
				text: ellipsis,
				...(first.token === undefined ? {} : { token: first.token }),
				...(first.link === undefined ? {} : { link: first.link }),
			},
		];
	}
	if (last.code === true || last.marker === true) {
		return [...out, { text: ellipsis, ...(last.link === undefined ? {} : { link: last.link }) }];
	}
	return [...out.slice(0, -1), { ...last, text: last.text + ellipsis }];
};

/**
 * Paint spans, then link them: the string a terminal shows.
 *
 * @remarks
 * Each span is painted with its token, and consecutive spans that share a link (by identity) are wrapped in one
 * hyperlink. Truncate and wrap first: painting is last, so an escape sequence is never cut.
 *
 * @internal
 */
export const paintSpans = (spans: ReadonlyArray<Span>, ctx: RenderContext): string => {
	const paint = (span: Span): string => {
		const toned = span.token === undefined ? span.text : ctx.paint(span.token, span.text);
		// A reveal marker is bold as well as `warning`, so it stands out of a diff line's own colour.
		const bold = span.strong === true || span.marker === true ? ctx.paint({ bold: true }, toned) : toned;
		return span.em === true ? ctx.paint({ italic: true }, bold) : bold;
	};
	let out = "";
	let i = 0;
	while (i < spans.length) {
		const start = spans[i] as Span;
		let run = paint(start);
		i++;
		if (start.link === undefined) {
			out += run;
			continue;
		}
		while (i < spans.length && (spans[i] as Span).link === start.link) {
			run += paint(spans[i] as Span);
			i++;
		}
		out += ctx.link(start.link, run);
	}
	return out;
};

const isLineBreak = (grapheme: string): boolean => grapheme === "\n" || grapheme === "\r\n" || grapheme === "\r";

const cellsWidth = (cells: ReadonlyArray<Cell>): number => cells.reduce((sum, cell) => sum + cell.width, 0);

/**
 * Options for {@link wrapSpans}.
 *
 * @internal
 */
export interface WrapOptions {
	/** Break a word longer than the width at the edge; `true` by default. When `false` it stays whole on its own line. */
	readonly hardBreak?: boolean;
}

/**
 * Word-wrap spans to `width` columns.
 *
 * @remarks
 * Spaces are the break points, and the space at a break is dropped, as are trailing spaces; spaces inside a line,
 * and the indentation of the first line or one after a newline, are kept. A newline is a forced break. A word
 * longer than the width starts on a line of its own and is broken at the edge, never inside a grapheme, so a wide
 * character never straddles it. A grapheme wider than the width (a width of 1 and a wide character) takes a line
 * to itself, the only way to make progress. With `hardBreak: false` a long word is not broken at all: it keeps a line
 * of its own and runs past the width, which is right for a URL or a path. A `width` under 1 is treated as 1. Each character keeps its span's
 * token and link.
 *
 * @internal
 */
export const wrapSpans = (
	spans: ReadonlyArray<Span>,
	width: number,
	options?: WrapOptions,
): ReadonlyArray<ReadonlyArray<Span>> => {
	const limit = Number.isNaN(width) ? 1 : Math.max(1, Math.floor(width));
	const cells = cellsOf(spans);
	const lines: Array<ReadonlyArray<Cell>> = [];
	let line: Array<Cell> = [];
	let used = 0;
	let keepLeading = true;
	const flush = (): void => {
		lines.push(line);
		line = [];
		used = 0;
	};

	let i = 0;
	while (i < cells.length) {
		if (isLineBreak((cells[i] as Cell).grapheme)) {
			flush();
			keepLeading = true;
			i++;
			continue;
		}
		const spaces: Array<Cell> = [];
		while (i < cells.length && (cells[i] as Cell).grapheme === " ") spaces.push(cells[i++] as Cell);
		const word: Array<Cell> = [];
		while (i < cells.length) {
			const { grapheme } = cells[i] as Cell;
			if (grapheme === " " || isLineBreak(grapheme)) break;
			word.push(cells[i++] as Cell);
		}
		if (word.length === 0) continue;

		const lead = line.length > 0 || keepLeading ? spaces : [];
		const leadWidth = cellsWidth(lead);
		const wordWidth = cellsWidth(word);
		if (used + leadWidth + wordWidth <= limit) {
			line.push(...lead, ...word);
			used += leadWidth + wordWidth;
			continue;
		}
		if (line.length > 0) {
			flush();
			keepLeading = false;
		}
		if (wordWidth <= limit || options?.hardBreak === false) {
			line.push(...word);
			used = wordWidth;
			continue;
		}
		for (const cell of word) {
			if (used + cell.width > limit && line.length > 0) {
				flush();
				keepLeading = false;
			}
			line.push(cell);
			used += cell.width;
		}
	}
	if (line.length > 0 || lines.length === 0) flush();
	return lines.map(spansFromCells);
};
