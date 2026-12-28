import { decode, encode } from "@jridgewell/sourcemap-codec";
import type { Plugin } from "rolldown";
import type { ParserOptions } from "rolldown/parseAst";
import { hexEscape, isControlByte } from "../internal/control-bytes.js";

/** One replacement in a chunk, as UTF-16 offsets. */
export interface Edit {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

/** What ends a generated line in a source map: every ECMAScript line terminator, as rolldown counts them. */
const LINE_END = /\r\n|[\n\r\u2028\u2029]/g;

const holdsControl = (code: string): boolean => {
	for (let at = 0; at < code.length; at++) if (isControlByte(code.charCodeAt(at))) return true;
	return false;
};

/** Adds to `edits` an escape for each raw control in the literal at `start` to `end`. */
const addEdits = (
	edits: Array<Edit>,
	code: string,
	{ start, end }: { readonly start: number; readonly end: number },
) => {
	for (let at = start; at < end; at++) {
		const unit = code.charCodeAt(at);
		if (!isControlByte(unit)) continue;
		let backslashes = 0;
		while (at - backslashes > start && code[at - backslashes - 1] === "\\") backslashes++;
		// An odd run ends in a backslash that escapes the control itself. The new escape brings its own, so it goes too.
		edits.push({ start: at - (backslashes % 2), end: at + 1, text: hexEscape(unit) });
	}
};

/**
 * The edits that write every raw control in a string, an untagged template or a regular expression of `code` as a
 * `\xNN` escape, in order. A comment and a tagged template's text keep theirs: one has no escapes, and the other's raw
 * value would change.
 */
const controlEdits = async (code: string, options: ParserOptions): Promise<ReadonlyArray<Edit>> => {
	const [{ parseAst }, { Visitor }] = await Promise.all([import("rolldown/parseAst"), import("rolldown/utils")]);
	const edits: Array<Edit> = [];
	const tagged = new Set<unknown>();
	new Visitor({
		// Entered before the quasis inside it.
		TaggedTemplateExpression: (node) => {
			for (const quasi of node.quasi.quasis) tagged.add(quasi);
		},
		Literal: (node) => addEdits(edits, code, node),
		TemplateElement: (node) => {
			if (!tagged.has(node)) addEdits(edits, code, node);
		},
	}).visit(parseAst(code, options));
	return edits.sort((a, b) => a.start - b.start);
};

/** `code` with each of `edits` made, which are in order and do not overlap. */
export const applyEdits = (code: string, edits: ReadonlyArray<Edit>): string => {
	const parts: Array<string> = [];
	let from = 0;
	for (const { start, end, text } of edits) {
		parts.push(code.slice(from, start), text);
		from = end;
	}
	parts.push(code.slice(from));
	return parts.join("");
};

/** `mappings` of `code` with each generated column moved past what the edits before it on its line added. */
const shiftMappings = (mappings: string, code: string, edits: ReadonlyArray<Edit>): string => {
	const lineStarts = [0, ...Array.from(code.matchAll(LINE_END), (match) => match.index + match[0].length)];
	const lines = decode(mappings);
	let next = 0;
	for (const [line, segments] of lines.entries()) {
		const lineStart = lineStarts[line] ?? code.length;
		const lineEnd = lineStarts[line + 1] ?? code.length;
		let shift = 0;
		for (const segment of segments) {
			for (let edit = edits[next]; edit !== undefined && edit.end <= lineStart + segment[0]; edit = edits[++next]) {
				shift += edit.text.length - (edit.end - edit.start);
			}
			segment[0] += shift;
		}
		while ((edits[next]?.start ?? lineEnd) < lineEnd) next++;
	}
	return encode(lines);
};

/** How a chunk reads: a declaration file as one, and CommonJS as sloppy code, whose octals a module would refuse. */
export const parserOptionsFor = (fileName: string, format: string | undefined): ParserOptions =>
	/\.d\.[cm]?ts$/.test(fileName) ? { lang: "dts" } : format === "cjs" ? { sourceType: "commonjs" } : {};

/**
 * Writes each raw control byte in a chunk's literals as an escape, and moves the chunk's source map with it.
 *
 * @remarks
 * Rolldown prints some control characters as raw bytes whatever the source spelled, and its minifier folds a
 * `String.fromCodePoint(30)` into a template holding the byte, so neither a source nor an option prevents it. The
 * declaration pass does the same to a literal type. A NUL makes git treat the file as binary, and a text lint refuses
 * the others. `generateBundle` sees each chunk as minified, and its source map as the asset that is written.
 *
 * @param onChunk - Told each chunk's file name and final code, for a caller that reports what is left raw.
 */
export const escapeControlsPlugin = (onChunk?: (fileName: string, code: string) => void): Plugin => ({
	name: "effected:escape-controls",
	async generateBundle(output, bundle) {
		for (const chunk of Object.values(bundle)) {
			if (chunk.type !== "chunk") continue;
			const { code } = chunk;
			// Parsing is the cost, and most bundles hold no such byte.
			const edits = holdsControl(code)
				? // A chunk the parser refuses, such as preserved JSX, keeps its bytes for the caller to report.
					await controlEdits(code, parserOptionsFor(chunk.fileName, output.format)).catch(() => [])
				: [];
			if (edits.length > 0) {
				chunk.code = applyEdits(code, edits);
				const map = chunk.sourcemapFileName == null ? undefined : bundle[chunk.sourcemapFileName];
				if (map?.type === "asset") {
					const json = typeof map.source === "string" ? map.source : new TextDecoder().decode(map.source);
					const parsed = JSON.parse(json) as { readonly mappings: string };
					map.source = JSON.stringify({ ...parsed, mappings: shiftMappings(parsed.mappings, code, edits) });
				}
			}
			onChunk?.(chunk.fileName, chunk.code);
		}
	},
});
