// The formatting/modification concept: non-mutating text splices (TomlEdit)
// that conservatively normalize whitespace or change a value at a path, both
// computed against the linear CST so comments and layout survive every
// operation. Format is syntactic and structural — every edit derives from an
// expression or value span, never from naive line splitting, so a byte
// inside a multi-line string is untouchable by construction. Modify resolves
// its path through the SEMANTIC view and pins the insertion-placement rules:
// root inserts land after the last root expression (before the first
// header), section inserts after the section's last non-trivia expression,
// dotted tables render as dotted keys appended to their defining section,
// and inline or implicit tables refuse with a typed error. insertTable rides
// the same semantic index to splice a whole `[a.b]` section in as one
// zero-length edit, then reparses its own output to prove it.
//
// Cycle firewall: the engine throws raw carriers (RawTomlError,
// GuardExceeded); this module materializes TomlDiagnostic instances and the
// tagged TomlModificationError. The dependency edge runs facade → engine
// only.

import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as LineEnding from "@effected/source/LineEnding";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { TomlErrorCodeRaw } from "./internal/diagnostics.js";
import { isRawTomlError } from "./internal/diagnostics.js";
import { MAX_NESTING_DEPTH, isGuardExceeded } from "./internal/limits.js";
import { parseExpressions } from "./internal/parser.js";
import { analyze } from "./internal/semantic.js";
import { renderInlineValue, renderKey, stringifyTableSection } from "./internal/stringifyValue.js";
import type { TomlParseError } from "./Toml.js";
import { Toml } from "./Toml.js";
import type { TomlDescribeOptions } from "./TomlDiagnostic.js";
import { TomlDiagnostic } from "./TomlDiagnostic.js";
import { TomlDocument } from "./TomlDocument.js";
import type { TomlPath, TomlRange, TomlSegment } from "./TomlEdit.js";
import { TomlEdit } from "./TomlEdit.js";
import type { TomlExpression, TomlInlineEntry, TomlValueNode } from "./TomlNode.js";
import {
	TomlArray,
	TomlArrayTableHeader,
	TomlInlineTable,
	TomlKeyValue,
	TomlString,
	TomlTableHeader,
	TomlTrivia,
} from "./TomlNode.js";

/**
 * A range accepted at the `format`/`formatToString` call sites: either a
 * {@link TomlRange} instance or a plain `{ offset, length }` literal (the two
 * are structurally interchangeable — only `offset`/`length` are read).
 *
 * @public
 */
export type TomlRangeLike = TomlRange | { readonly offset: number; readonly length: number };

/**
 * Options controlling formatting and modification behavior. The only knob is
 * `newline`: for `format` it normalizes every newline outside multi-line
 * strings; for `modify` it overrides the dominant newline inherited by
 * inserted lines.
 *
 * @public
 */
export class TomlFormattingOptions extends Schema.Class<TomlFormattingOptions>("TomlFormattingOptions")({
	newline: Schema.optionalKey(Schema.Literals(["\n", "\r\n"])),
}) {}

/**
 * Options for `TomlFormat.insertTable`: where the new table goes when the
 * default placement is not wanted, which table a touching comment run
 * belongs to, and the newline its lines use.
 *
 * @remarks
 * `after` names an existing table by its key path (`["a", "b"]` for
 * `[a.b]`; an array of tables means its last element). The new table lands
 * after that table and every table beneath it, in place of the default
 * placement. `newline` overrides the document's dominant newline for the
 * inserted lines, as {@link TomlFormattingOptions}' does for `modify`.
 *
 * `comments` decides one ambiguous case: a run of comment lines directly
 * under the anchor table's last line that runs straight into the next
 * header, with no blank line on either side. `"next"` (the default) reads
 * it as the next table's leading comment, so it stays above that table and
 * the new table goes before it. `"anchor"` reads it as the anchor table's
 * trailing comment, so the new table goes after it. A run ended by a blank
 * line or the end of the document belongs to the anchor table under
 * either value, and a run after a blank line belongs to what follows it.
 *
 * @public
 */
export class TomlInsertTableOptions extends Schema.Class<TomlInsertTableOptions>("TomlInsertTableOptions")({
	after: Schema.optionalKey(Schema.Array(Schema.String)),
	comments: Schema.optionalKey(Schema.Literals(["next", "anchor"])),
	newline: Schema.optionalKey(Schema.Literals(["\n", "\r\n"])),
}) {}

/**
 * Raised when `TomlFormat.modify` cannot resolve the requested path against
 * the document's semantic view, when the insertion target refuses (an inline
 * table or an implicitly created table), or when the replacement value
 * cannot render as TOML; and when `TomlFormat.insertTable` refuses a table
 * (it exists, a key of that name holds a value, its parent is an inline
 * table or another value, an array of tables is in the way) or cannot
 * render its entries. Carries one structured {@link TomlDiagnostic} — never
 * a collapsed `reason` string. The `message` can quote a key of the document
 * or of the new value; {@link TomlModificationError.describe} with
 * `{ content: false }` leaves it out.
 *
 * @public
 */
export class TomlModificationError extends Schema.TaggedError<TomlModificationError>()("TomlModificationError", {
	diagnostic: TomlDiagnostic,
}) {
	override get message(): string {
		return this.describe();
	}

	/**
	 * The failure as one line: the `message`, or with `content: false` the
	 * code and, when the failure points into the document, the 1-based
	 * position. A failure that points nowhere (the new value cannot be
	 * written, an `after` names no table) has the code alone.
	 *
	 * @param options - Optional {@link TomlDescribeOptions}; `content`
	 *   defaults to `true`, which is the `message`.
	 * @returns The rendered line.
	 */
	describe(options?: TomlDescribeOptions): string {
		const { code, message, offset, length } = this.diagnostic;
		if (options?.content !== false) return `TOML modification failed: ${code} ${message}`;
		// An unlocated failure is materialized at offset 0 with length 0; every located one has one or the other.
		const located = offset > 0 || length > 0;
		return `TOML modification failed: ${located ? this.diagnostic.describe(options) : code}`;
	}
}

// ── Internal: shared text helpers ───────────────────────────────────────────

const TAB = 0x09;
const LF = 0x0a;
const CR = 0x0d;
const SPACE = 0x20;
const BANG = 0x21;
const HASH = 0x23;

const isWs = (code: number): boolean => code === SPACE || code === TAB;

const scanWs = (source: string, pos: number, end: number): number => {
	let i = pos;
	while (i < end && isWs(source.charCodeAt(i))) {
		i++;
	}
	return i;
};

const scanWsBack = (source: string, pos: number, start: number): number => {
	let i = pos;
	while (i > start && isWs(source.charCodeAt(i - 1))) {
		i--;
	}
	return i;
};

/**
 * The newline to write into a parsed document: CRLF when it is the document's
 * ending, else LF. Call it on text that parsed: a bare CR is not TOML, so
 * `LineEnding.detect` is counting LF and CRLF only.
 */
const dominantNewline = (source: string): "\n" | "\r\n" => (LineEnding.detect(source) === "\r\n" ? "\r\n" : "\n");

// ── Internal: format ─────────────────────────────────────────────────────────

/** A raw splice tagged with its owning expression's span for range filtering. */
interface TaggedEdit {
	readonly offset: number;
	readonly length: number;
	readonly newText: string;
	readonly exprOffset: number;
	readonly exprEnd: number;
}

/** Multi-line string value spans — the bytes formatting must never touch. */
const collectMultilineSpans = (node: TomlValueNode, out: Array<readonly [number, number]>): void => {
	if (node instanceof TomlString) {
		if (node.style === "multiline-basic" || node.style === "multiline-literal") {
			out.push([node.offset, node.offset + node.length]);
		}
		return;
	}
	if (node instanceof TomlArray) {
		for (const item of node.items) {
			collectMultilineSpans(item, out);
		}
		return;
	}
	if (node instanceof TomlInlineTable) {
		for (const entry of node.entries) {
			collectMultilineSpans(entry.value, out);
		}
	}
};

/** Accumulates format edits for one document; drops no-op splices to keep format idempotent. */
class FormatEmitter {
	readonly edits: Array<TaggedEdit> = [];
	constructor(private readonly source: string) {}

	push(expr: TomlExpression, offset: number, length: number, newText: string): void {
		if (this.source.slice(offset, offset + length) !== newText) {
			this.edits.push({ offset, length, newText, exprOffset: expr.offset, exprEnd: expr.offset + expr.length });
		}
	}
}

/** Rule 2: strip the expression's leading indentation (the first line's BOM excluded). */
const formatLeading = (source: string, emit: FormatEmitter, expr: TomlExpression): void => {
	let start = expr.offset;
	if (start === 0 && ByteOrderMark.detect(source)) {
		start = 1;
	}
	const end = scanWs(source, start, expr.offset + expr.length);
	if (end > start) {
		emit.push(expr, start, end - start, "");
	}
};

/** Rule 4 (space after `#`) and the rule-3 trailing-whitespace strip, for one comment body. */
const formatCommentBody = (
	source: string,
	emit: FormatEmitter,
	expr: TomlExpression,
	bodyStart: number,
	lineEnd: number,
): void => {
	const bodyEnd = scanWsBack(source, lineEnd, bodyStart);
	if (bodyEnd < lineEnd) {
		emit.push(expr, bodyEnd, lineEnd - bodyEnd, "");
	}
	if (bodyEnd > bodyStart) {
		const code = source.charCodeAt(bodyStart);
		if (code !== SPACE && code !== TAB && code !== BANG) {
			emit.push(expr, bodyStart, 0, " ");
		}
	}
};

/** Rule 3: the run between an expression's content end and its newline — trailing ws and the comment gap. */
const formatTail = (source: string, emit: FormatEmitter, expr: TomlExpression, contentEnd: number): void => {
	const exprEnd = expr.offset + expr.length;
	let nlStart = exprEnd;
	if (nlStart > contentEnd && source.charCodeAt(nlStart - 1) === LF) {
		nlStart -= 1;
		if (nlStart > contentEnd && source.charCodeAt(nlStart - 1) === CR) {
			nlStart -= 1;
		}
	}
	// The tail grammar is whitespace then an optional comment, so the first
	// non-ws character is `#` or there is no comment — a bounded scan, never
	// an unbounded indexOf across the rest of the document.
	const hashIdx = scanWs(source, contentEnd, nlStart);
	if (hashIdx >= nlStart || source.charCodeAt(hashIdx) !== HASH) {
		if (nlStart > contentEnd) {
			emit.push(expr, contentEnd, nlStart - contentEnd, "");
		}
		return;
	}
	emit.push(expr, contentEnd, hashIdx - contentEnd, " ");
	formatCommentBody(source, emit, expr, hashIdx + 1, nlStart);
};

/** Rules 2–4 over a trivia run's blank and comment-only lines. */
const formatTrivia = (source: string, emit: FormatEmitter, expr: TomlTrivia): void => {
	const end = expr.offset + expr.length;
	let i = expr.offset;
	while (i < end) {
		const lineStart = i;
		let j = i;
		while (j < end && source.charCodeAt(j) !== LF && source.charCodeAt(j) !== CR) {
			j++;
		}
		let start = lineStart;
		if (start === 0 && ByteOrderMark.detect(source)) {
			start = 1;
		}
		const wsEnd = scanWs(source, start, j);
		if (wsEnd >= j) {
			if (j > start) {
				emit.push(expr, start, j - start, "");
			}
		} else {
			if (wsEnd > start) {
				emit.push(expr, start, wsEnd - start, "");
			}
			formatCommentBody(source, emit, expr, wsEnd + 1, j);
		}
		if (j < end && source.charCodeAt(j) === CR && j + 1 < end && source.charCodeAt(j + 1) === LF) {
			j += 2;
		} else if (j < end) {
			j += 1;
		}
		i = j;
	}
};

/** Rule 6: normalize every newline within the expression span, skipping the protected string spans. */
const normalizeNewlines = (
	source: string,
	emit: FormatEmitter,
	expr: TomlExpression,
	protectedSpans: ReadonlyArray<readonly [number, number]>,
	target: "\n" | "\r\n",
): void => {
	const end = expr.offset + expr.length;
	let p = 0;
	let i = expr.offset;
	while (i < end) {
		while (p < protectedSpans.length && protectedSpans[p][1] <= i) {
			p++;
		}
		if (p < protectedSpans.length && i >= protectedSpans[p][0]) {
			i = protectedSpans[p][1];
			continue;
		}
		const code = source.charCodeAt(i);
		if (code === CR && i + 1 < end && source.charCodeAt(i + 1) === LF) {
			if (target === "\n") {
				emit.push(expr, i, 2, "\n");
			}
			i += 2;
		} else if (code === LF) {
			if (target === "\r\n") {
				emit.push(expr, i, 1, "\r\n");
			}
			i += 1;
		} else {
			i += 1;
		}
	}
};

/** The position just past a header's closing bracket(s). */
const headerContentEnd = (source: string, expr: TomlTableHeader | TomlArrayTableHeader): number => {
	const lastKey = expr.keyPath[expr.keyPath.length - 1];
	const bracket = scanWs(source, lastKey.offset + lastKey.length, expr.offset + expr.length);
	return bracket + (expr instanceof TomlArrayTableHeader ? 2 : 1);
};

/** All six format rules over the expression list; `[]` on malformed input (never corrupt it). */
const computeFormatEdits = (source: string, options: TomlFormattingOptions | undefined): Array<TaggedEdit> => {
	let expressions: ReadonlyArray<TomlExpression>;
	try {
		expressions = parseExpressions(source);
	} catch {
		return [];
	}
	const emit = new FormatEmitter(source);
	const target = options?.newline;
	for (const expr of expressions) {
		let protectedSpans: ReadonlyArray<readonly [number, number]> = [];
		if (expr instanceof TomlTrivia) {
			formatTrivia(source, emit, expr);
		} else if (expr instanceof TomlKeyValue) {
			formatLeading(source, emit, expr);
			const lastKey = expr.keyPath[expr.keyPath.length - 1];
			const keyEnd = lastKey.offset + lastKey.length;
			emit.push(expr, keyEnd, expr.value.offset - keyEnd, " = ");
			formatTail(source, emit, expr, expr.value.offset + expr.value.length);
			if (target !== undefined) {
				const spans: Array<readonly [number, number]> = [];
				collectMultilineSpans(expr.value, spans);
				protectedSpans = spans;
			}
		} else {
			formatLeading(source, emit, expr);
			formatTail(source, emit, expr, headerContentEnd(source, expr));
		}
		if (target !== undefined) {
			normalizeNewlines(source, emit, expr, protectedSpans, target);
		}
	}
	// Rule 5: a single final newline.
	if (expressions.length > 0 && source.charCodeAt(source.length - 1) !== LF) {
		const last = expressions[expressions.length - 1];
		emit.push(last, source.length, 0, target ?? dominantNewline(source));
	}
	return emit.edits;
};

// ── Internal: modify — the semantic index ───────────────────────────────────

/** One document section: the root run or a header's contiguous run of expressions. */
interface Section {
	readonly header: TomlTableHeader | TomlArrayTableHeader | undefined;
	/** End offset of the section's last non-trivia expression — the insertion point. */
	insertAfter: number | undefined;
}

/** A table in the resolution tree, tagged with how it came to exist and where inserts land. */
interface ResTable {
	readonly kind: "table";
	origin: "root" | "explicit" | "implicit" | "dotted" | "element";
	readonly entries: Map<string, ResNode>;
	sectionIndex: number;
	/** Dotted tables only: the key path relative to the defining section's header. */
	readonly relPath: ReadonlyArray<string>;
}

interface ResArrayTables {
	readonly kind: "array-tables";
	readonly elements: Array<ResTable>;
}

/** A value assigned by a key-value expression; `expr` is the deletable host line. */
interface ResValue {
	readonly kind: "value";
	readonly node: TomlValueNode;
	readonly expr: TomlKeyValue;
}

type ResNode = ResTable | ResArrayTables | ResValue;

const mkTable = (origin: ResTable["origin"], sectionIndex = 0, relPath: ReadonlyArray<string> = []): ResTable => ({
	kind: "table",
	origin,
	entries: new Map(),
	sectionIndex,
	relPath,
});

/** Descend into a navigable node: tables pass through, array-of-tables yield their last element. */
const intoTable = (node: ResNode | undefined): ResTable => {
	if (node !== undefined && node.kind === "array-tables") {
		return node.elements[node.elements.length - 1];
	}
	if (node !== undefined && node.kind === "table") {
		return node;
	}
	// The semantic pass already validated every navigation; reaching a value here is an invariant violation.
	throw new Error("invariant: semantic pass admitted a value where a table was navigated");
};

/**
 * Build the resolution tree and section list by riding `analyze`'s visitor.
 * The expressions were validated at parse time, so the walk cannot throw;
 * `onKeyValue` paths are name-only, so array-of-tables element association
 * comes from descending into the LAST element — expressions arrive in
 * document order, so the last element is always the current one.
 */
const buildSemanticIndex = (
	expressions: ReadonlyArray<TomlExpression>,
): { readonly root: ResTable; readonly sections: ReadonlyArray<Section> } => {
	const sections: Array<Section> = [{ header: undefined, insertAfter: undefined }];
	for (const expr of expressions) {
		if (expr instanceof TomlTableHeader || expr instanceof TomlArrayTableHeader) {
			sections.push({ header: expr, insertAfter: expr.offset + expr.length });
		} else if (!(expr instanceof TomlTrivia)) {
			sections[sections.length - 1].insertAfter = expr.offset + expr.length;
		}
	}
	const root = mkTable("root");
	let sectionCounter = 0;
	const navigateHeaderPrefix = (path: ReadonlyArray<string>): ResTable => {
		let current = root;
		for (let i = 0; i < path.length - 1; i++) {
			let child = current.entries.get(path[i]);
			if (child === undefined) {
				child = mkTable("implicit");
				current.entries.set(path[i], child);
			}
			current = intoTable(child);
		}
		return current;
	};
	analyze(expressions, {
		onTableStart: (path, header) => {
			if (header === undefined) {
				return;
			}
			sectionCounter += 1;
			const parent = navigateHeaderPrefix(path);
			const name = path[path.length - 1];
			const existing = parent.entries.get(name);
			if (existing !== undefined && existing.kind === "table") {
				existing.origin = "explicit";
				existing.sectionIndex = sectionCounter;
			} else {
				parent.entries.set(name, mkTable("explicit", sectionCounter));
			}
		},
		onArrayTableStart: (path, _index, _header) => {
			sectionCounter += 1;
			const parent = navigateHeaderPrefix(path);
			const name = path[path.length - 1];
			const existing = parent.entries.get(name);
			if (existing !== undefined && existing.kind === "array-tables") {
				existing.elements.push(mkTable("element", sectionCounter));
			} else {
				parent.entries.set(name, { kind: "array-tables", elements: [mkTable("element", sectionCounter)] });
			}
		},
		onKeyValue: (path, expr) => {
			const names = expr.keyPath.map((key) => key.value);
			let current = root;
			for (let i = 0; i < path.length - names.length; i++) {
				current = intoTable(current.entries.get(path[i]));
			}
			for (let j = 0; j < names.length - 1; j++) {
				let child = current.entries.get(names[j]);
				if (child === undefined) {
					child = mkTable("dotted", sectionCounter, names.slice(0, j + 1));
					current.entries.set(names[j], child);
				}
				current = intoTable(child);
			}
			current.entries.set(names[names.length - 1], { kind: "value", node: expr.value, expr });
		},
	});
	return { root, sections };
};

// ── Internal: modify — path resolution ──────────────────────────────────────

/** Thrown by the pure resolution helpers; `modify` materializes {@link TomlModificationError}. */
class ModifyFailure extends Error {
	constructor(
		readonly code: TomlErrorCodeRaw,
		message: string,
		readonly offset: number,
		readonly len: number,
	) {
		super(message);
		this.name = "ModifyFailure";
	}
}

const failResolve = (code: TomlErrorCodeRaw, message: string, offset = 0, length = 0): never => {
	throw new ModifyFailure(code, message, offset, length);
};

const requireIndex = (segment: TomlSegment, what: string, offset: number, length: number): number => {
	if (typeof segment !== "number" || !Number.isInteger(segment) || segment < 0) {
		return failResolve(
			"DottedKeyConflict",
			`${what} requires a non-negative integer index, received "${String(segment)}"`,
			offset,
			length,
		);
	}
	return segment;
};

interface Candidate {
	readonly entry: TomlInlineEntry;
	readonly index: number;
}

type DeleteTarget =
	| { readonly kind: "expression"; readonly expr: TomlKeyValue }
	| { readonly kind: "inline-entry"; readonly table: TomlInlineTable; readonly index: number }
	| { readonly kind: "array-item"; readonly array: TomlArray; readonly index: number };

type Cursor =
	| { readonly t: "table"; readonly table: ResTable }
	| { readonly t: "array-tables"; readonly node: ResArrayTables }
	| { readonly t: "cst"; readonly node: TomlValueNode; readonly del: DeleteTarget }
	| {
			readonly t: "inline";
			readonly table: TomlInlineTable;
			readonly candidates: ReadonlyArray<Candidate>;
			readonly depth: number;
	  };

/** Wrap a CST value as a cursor; inline tables open as an entry scope (dotted keys included). */
const cstCursor = (node: TomlValueNode, del: DeleteTarget): Cursor =>
	node instanceof TomlInlineTable
		? { t: "inline", table: node, candidates: node.entries.map((entry, index) => ({ entry, index })), depth: 0 }
		: { t: "cst", node, del };

const stepInline = (
	cur: Extract<Cursor, { t: "inline" }>,
	key: string,
): { readonly matches: ReadonlyArray<Candidate>; readonly full: Candidate | undefined } => {
	const matches = cur.candidates.filter((candidate) => candidate.entry.keyPath[cur.depth].value === key);
	const full = matches.length === 1 && matches[0].entry.keyPath.length === cur.depth + 1 ? matches[0] : undefined;
	return { matches, full };
};

/** One navigation step (never the terminal segment). */
const step = (cur: Cursor, segment: TomlSegment): Cursor => {
	if (cur.t === "table") {
		const key = String(segment);
		const child = cur.table.entries.get(key);
		if (child === undefined) {
			return failResolve(
				"DottedKeyConflict",
				`key "${key}" does not resolve — intermediate tables are never auto-created`,
			);
		}
		if (child.kind === "table") {
			return { t: "table", table: child };
		}
		if (child.kind === "array-tables") {
			return { t: "array-tables", node: child };
		}
		return cstCursor(child.node, { kind: "expression", expr: child.expr });
	}
	if (cur.t === "array-tables") {
		const idx = requireIndex(segment, "an array of tables", 0, 0);
		if (idx >= cur.node.elements.length) {
			return failResolve("DottedKeyConflict", `array-of-tables index ${idx} is out of bounds`);
		}
		return { t: "table", table: cur.node.elements[idx] };
	}
	if (cur.t === "inline") {
		const key = String(segment);
		const { matches, full } = stepInline(cur, key);
		if (matches.length === 0) {
			return failResolve(
				"DottedKeyConflict",
				`key "${key}" does not resolve in the inline table`,
				cur.table.offset,
				cur.table.length,
			);
		}
		if (full !== undefined) {
			return cstCursor(full.entry.value, { kind: "inline-entry", table: cur.table, index: full.index });
		}
		return { t: "inline", table: cur.table, candidates: matches, depth: cur.depth + 1 };
	}
	const node = cur.node;
	if (node instanceof TomlArray) {
		const idx = requireIndex(segment, "an array", node.offset, node.length);
		if (idx >= node.items.length) {
			return failResolve("DottedKeyConflict", `array index ${idx} is out of bounds`, node.offset, node.length);
		}
		return cstCursor(node.items[idx], { kind: "array-item", array: node, index: idx });
	}
	return failResolve("DottedKeyConflict", "cannot navigate through a scalar value", node.offset, node.length);
};

// ── Internal: modify — terminal edits ───────────────────────────────────────

interface RawEdit {
	readonly offset: number;
	readonly length: number;
	readonly newText: string;
}

interface ModifyContext {
	readonly source: string;
	readonly sections: ReadonlyArray<Section>;
	readonly nl: "\n" | "\r\n";
	/** The caller's path, named in a rendering diagnostic. */
	readonly path: TomlPath;
}

/** Delete one array item, splicing the separator: leading comma for a last item, trailing for the rest. */
const spliceArrayItem = (array: TomlArray, index: number): RawEdit => {
	const items = array.items;
	if (items.length === 1) {
		return { offset: array.offset + 1, length: array.length - 2, newText: "" };
	}
	if (index < items.length - 1) {
		return { offset: items[index].offset, length: items[index + 1].offset - items[index].offset, newText: "" };
	}
	const prevEnd = items[index - 1].offset + items[index - 1].length;
	return { offset: prevEnd, length: items[index].offset + items[index].length - prevEnd, newText: "" };
};

/** Delete one inline-table entry with the same separator-splicing rule. */
const spliceInlineEntry = (table: TomlInlineTable, index: number): RawEdit => {
	const entries = table.entries;
	if (entries.length === 1) {
		return { offset: table.offset + 1, length: table.length - 2, newText: "" };
	}
	if (index < entries.length - 1) {
		return { offset: entries[index].offset, length: entries[index + 1].offset - entries[index].offset, newText: "" };
	}
	const prevEnd = entries[index - 1].offset + entries[index - 1].length;
	return { offset: prevEnd, length: entries[index].offset + entries[index].length - prevEnd, newText: "" };
};

/** The pinned insertion-placement rules: where a new `key = value` line lands and how its key renders. */
const insertEdit = (table: ResTable, key: string, value: unknown, ctx: ModifyContext): RawEdit => {
	if (table.origin === "implicit") {
		return failResolve(
			"DottedKeyConflict",
			"the table was created implicitly by a longer header and has no section of its own to insert into",
		);
	}
	const keyPath = table.origin === "dotted" ? [...table.relPath, key] : [key];
	const line = `${keyPath.map((segment) => renderKey(segment, ctx.path)).join(".")} = ${renderInlineValue(value, ctx.path)}`;
	let offset: number;
	if (table.sectionIndex === 0) {
		const firstHeader = ctx.sections.length > 1 ? ctx.sections[1].header : undefined;
		offset = ctx.sections[0].insertAfter ?? firstHeader?.offset ?? 0;
	} else {
		const section = ctx.sections[table.sectionIndex];
		offset = section.insertAfter ?? 0;
	}
	const needLeading = offset > 0 && ctx.source.charCodeAt(offset - 1) !== LF;
	return { offset, length: 0, newText: `${needLeading ? ctx.nl : ""}${line}${ctx.nl}` };
};

/** Resolve the final segment against the parent cursor and produce the terminal edits. */
const terminal = (cur: Cursor, segment: TomlSegment, value: unknown, ctx: ModifyContext): Array<RawEdit> => {
	if (cur.t === "table") {
		const key = String(segment);
		const existing = cur.table.entries.get(key);
		if (value === undefined) {
			if (existing === undefined) {
				return [];
			}
			if (existing.kind !== "value") {
				return failResolve("DottedKeyConflict", `"${key}" is a table section, not a deletable value`);
			}
			return [{ offset: existing.expr.offset, length: existing.expr.length, newText: "" }];
		}
		if (existing === undefined) {
			return [insertEdit(cur.table, key, value, ctx)];
		}
		if (existing.kind !== "value") {
			return failResolve("DottedKeyConflict", `"${key}" is already defined as a table and cannot become a value`);
		}
		return [
			{ offset: existing.node.offset, length: existing.node.length, newText: renderInlineValue(value, ctx.path) },
		];
	}
	if (cur.t === "array-tables") {
		const idx = requireIndex(segment, "an array of tables", 0, 0);
		if (value === undefined && idx >= cur.node.elements.length) {
			return [];
		}
		return failResolve(
			"DottedKeyConflict",
			idx < cur.node.elements.length
				? `array-of-tables element ${idx} is a table section, not an addressable value`
				: `array-of-tables index ${idx} is out of bounds`,
		);
	}
	if (cur.t === "inline") {
		const key = String(segment);
		const { matches, full } = stepInline(cur, key);
		if (value === undefined) {
			if (matches.length === 0) {
				return [];
			}
			if (full === undefined) {
				return failResolve(
					"DottedKeyConflict",
					`"${key}" is a dotted-key group inside an inline table, not a single entry`,
					cur.table.offset,
					cur.table.length,
				);
			}
			return [spliceInlineEntry(cur.table, full.index)];
		}
		if (matches.length === 0) {
			return failResolve(
				"InlineTableExtended",
				`inline table cannot be extended with new key "${key}"`,
				cur.table.offset,
				cur.table.length,
			);
		}
		if (full === undefined) {
			return failResolve(
				"DottedKeyConflict",
				`"${key}" is a dotted-key group inside an inline table, not a single entry`,
				cur.table.offset,
				cur.table.length,
			);
		}
		return [
			{ offset: full.entry.value.offset, length: full.entry.value.length, newText: renderInlineValue(value, ctx.path) },
		];
	}
	const node = cur.node;
	if (node instanceof TomlArray) {
		const idx = requireIndex(segment, "an array", node.offset, node.length);
		if (value === undefined) {
			if (idx >= node.items.length) {
				return [];
			}
			return [spliceArrayItem(node, idx)];
		}
		if (idx >= node.items.length) {
			return failResolve(
				"DottedKeyConflict",
				`array index ${idx} is out of bounds — modify never appends array elements`,
				node.offset,
				node.length,
			);
		}
		return [
			{ offset: node.items[idx].offset, length: node.items[idx].length, newText: renderInlineValue(value, ctx.path) },
		];
	}
	return failResolve("DottedKeyConflict", "cannot address a key beneath a scalar value", node.offset, node.length);
};

// ── Internal: insertTable ───────────────────────────────────────────────────

const startsWith = (path: ReadonlyArray<string>, prefix: ReadonlyArray<string>): boolean =>
	prefix.length <= path.length && prefix.every((segment, i) => path[i] === segment);

/**
 * The index of the last section in `prefix`'s group: a section whose header
 * path starts with `prefix`, or the section that defines `table` when dotted
 * keys created it. Sections before `floor` (the last array-of-tables element
 * the path descends into) belong to earlier elements and never count.
 */
const groupEnd = (
	headerPaths: ReadonlyArray<ReadonlyArray<string> | undefined>,
	prefix: ReadonlyArray<string>,
	table: ResTable | undefined,
	floor: number,
): number | undefined => {
	let last: number | undefined;
	if (table !== undefined && table.origin === "dotted" && table.sectionIndex >= floor) {
		last = table.sectionIndex;
	}
	for (let i = Math.max(floor, 1); i < headerPaths.length; i++) {
		const header = headerPaths[i];
		if (header !== undefined && startsWith(header, prefix) && (last === undefined || i > last)) {
			last = i;
		}
	}
	return last;
};

/**
 * Extend `anchor` (a line start, or the end of text) over the comment lines
 * attached to the content before it. A run of comment-only lines directly
 * after the content is attached when a blank line or the end of the document
 * ends it. A run that runs straight into the next header belongs to that
 * header under `"next"`, so the anchor stays put, and to the content before
 * it under `"anchor"`.
 */
const attachedCommentsEnd = (source: string, anchor: number, comments: "next" | "anchor"): number => {
	let pos = anchor;
	while (pos < source.length) {
		const first = scanWs(source, pos, source.length);
		if (first >= source.length) {
			return pos;
		}
		const code = source.charCodeAt(first);
		if (code === LF || code === CR) {
			return pos;
		}
		if (code !== HASH) {
			return comments === "anchor" ? pos : anchor;
		}
		const lf = source.indexOf("\n", first);
		pos = lf === -1 ? source.length : lf + 1;
	}
	return pos;
};

/** Whether the line that ends just before `pos` (at a newline) is blank. */
const blankLineBefore = (source: string, pos: number): boolean => {
	let end = pos - 1;
	if (end > 0 && source.charCodeAt(end - 1) === CR) {
		end -= 1;
	}
	const start = scanWsBack(source, end, 0);
	return start === 0 || source.charCodeAt(start - 1) === LF;
};

/**
 * Resolve a table path through the semantic index the way a header does:
 * an array of tables descends into its last element. Returns the tables
 * along the way (`chain[k]` is the table at `path[0..k)`, `undefined` once a
 * segment is missing) and the floor section of the last element entered.
 */
const resolveTablePath = (
	root: ResTable,
	path: ReadonlyArray<string>,
	what: string,
): { readonly chain: ReadonlyArray<ResTable | undefined>; readonly floor: number } => {
	const chain: Array<ResTable | undefined> = [root];
	let current: ResTable | undefined = root;
	let floor = 0;
	for (const segment of path) {
		const child: ResNode | undefined = current?.entries.get(segment);
		if (child === undefined) {
			current = undefined;
		} else if (child.kind === "value") {
			return child.node instanceof TomlInlineTable
				? failResolve(
						"InlineTableExtended",
						`${what} "${segment}" is an inline table, which no header can extend`,
						child.node.offset,
						child.node.length,
					)
				: failResolve(
						"DottedKeyConflict",
						`${what} "${segment}" holds a value, not a table`,
						child.node.offset,
						child.node.length,
					);
		} else if (child.kind === "array-tables") {
			current = child.elements[child.elements.length - 1];
			floor = Math.max(floor, current.sectionIndex);
		} else {
			current = child;
		}
		chain.push(current);
	}
	return { chain, floor };
};

/** Refuse a new table whose name is already taken under `parent`. */
const checkTerminal = (
	parent: ResTable,
	name: string,
	entries: Readonly<Record<string, unknown>>,
	sections: ReadonlyArray<Section>,
): undefined => {
	const existing = parent.entries.get(name);
	if (existing === undefined) {
		return;
	}
	if (existing.kind === "value") {
		return failResolve(
			"DuplicateKey",
			`key "${name}" already holds a value`,
			existing.expr.offset,
			existing.expr.length,
		);
	}
	if (existing.kind === "array-tables") {
		const header = sections[existing.elements[0].sectionIndex].header;
		return failResolve(
			"ArrayOfTablesConflict",
			`"${name}" is already an array of tables`,
			header?.offset,
			header?.length,
		);
	}
	if (existing.origin === "explicit") {
		const header = sections[existing.sectionIndex].header;
		return failResolve("TableRedefined", `table "${name}" already exists`, header?.offset, header?.length);
	}
	if (existing.origin === "dotted") {
		return failResolve("DottedKeyConflict", `table "${name}" was created by dotted keys and cannot take a header`);
	}
	// An implicit table (created by a longer header) may be defined once; its
	// entries must not collide with what the longer headers already put there.
	for (const key of Object.keys(entries)) {
		if (existing.entries.has(key)) {
			return failResolve("DuplicateKey", `entry "${key}" collides with the existing "${name}.${key}"`);
		}
	}
};

/** Navigate a decoded value the way a header does; `undefined` when it does not land on a table. */
const landedTable = (value: unknown, path: ReadonlyArray<string>): Record<string, unknown> | undefined => {
	let current: unknown = value;
	for (const segment of path) {
		if (Array.isArray(current)) {
			current = current[current.length - 1];
		}
		if (typeof current !== "object" || current === null || !Object.hasOwn(current, segment)) {
			return undefined;
		}
		current = (current as Record<string, unknown>)[segment];
	}
	if (Array.isArray(current)) {
		current = current[current.length - 1];
	}
	return typeof current === "object" && current !== null && !Array.isArray(current)
		? (current as Record<string, unknown>)
		: undefined;
};

/** The one insertion edit: the section text with one blank line each side. */
const insertTableEdit = (
	source: string,
	path: ReadonlyArray<string>,
	entries: Readonly<Record<string, unknown>>,
	after: ReadonlyArray<string> | undefined,
	comments: "next" | "anchor",
	nl: "\n" | "\r\n",
	root: ResTable,
	sections: ReadonlyArray<Section>,
): RawEdit => {
	const { chain, floor } = resolveTablePath(root, path.slice(0, -1), "parent");
	const parent = chain[chain.length - 1];
	if (parent !== undefined) {
		checkTerminal(parent, path[path.length - 1], entries, sections);
	}
	const headerPaths = sections.map((section) => section.header?.keyPath.map((key) => key.value));
	let anchorSection: number | undefined;
	if (after !== undefined) {
		const resolved = resolveTablePath(root, after, "after");
		const target = resolved.chain[resolved.chain.length - 1];
		if (target === undefined) {
			return failResolve("DottedKeyConflict", `after: table "${after.join(".")}" does not exist`);
		}
		anchorSection = groupEnd(headerPaths, after, target, resolved.floor);
		if (anchorSection === undefined) {
			return failResolve("DottedKeyConflict", `after: table "${after.join(".")}" has no section to follow`);
		}
		if (anchorSection < floor) {
			return failResolve(
				"ArrayOfTablesConflict",
				"after: places the table before the array-of-tables element its path joins",
			);
		}
	} else {
		for (let k = path.length - 1; k >= 1 && anchorSection === undefined; k--) {
			anchorSection = groupEnd(headerPaths, path.slice(0, k), chain[k], floor);
		}
	}
	const pos =
		anchorSection === undefined
			? source.length
			: attachedCommentsEnd(source, sections[anchorSection].insertAfter ?? 0, comments);
	const lead = pos === 0 ? "" : source.charCodeAt(pos - 1) !== LF ? nl + nl : blankLineBefore(source, pos) ? "" : nl;
	const next = scanWs(source, pos, source.length);
	const trail = next >= source.length || source.charCodeAt(next) === LF || source.charCodeAt(next) === CR ? "" : nl;
	return { offset: pos, length: 0, newText: `${lead}${stringifyTableSection(path, entries, nl)}${trail}` };
};

// ── Internal: shared failure materialization ───────────────────────────────

/** A {@link TomlModificationError} positioned in `text`. */
const modificationError = (
	text: string,
	code: TomlErrorCodeRaw,
	message: string,
	offset = 0,
	length = 0,
): TomlModificationError =>
	new TomlModificationError({ diagnostic: TomlDiagnostic.fromRaw(text, { code, message, offset, length }) });

/**
 * Materialize a throw from the resolution helpers or the engine (a
 * `ModifyFailure`, a `RawTomlError` from the stringifier, a `GuardExceeded`
 * depth trip) as a {@link TomlModificationError}. Anything else is a genuine
 * defect and rethrows.
 */
const toModificationError = (text: string, defect: unknown): TomlModificationError => {
	if (defect instanceof ModifyFailure) {
		return modificationError(text, defect.code, defect.message, defect.offset, defect.len);
	}
	if (isRawTomlError(defect)) {
		return new TomlModificationError({ diagnostic: TomlDiagnostic.fromRaw(text, defect.diagnostic) });
	}
	if (isGuardExceeded(defect)) {
		return modificationError(text, "NestingDepthExceeded", defect.message, defect.offset);
	}
	throw defect;
};

/** Parse `text` and build its semantic index; a semantic diagnostic fails as a modification error. */
const indexDocument = (
	text: string,
): Result.Result<ReturnType<typeof buildSemanticIndex>, TomlParseError | TomlModificationError> => {
	const parsed = TomlDocument.parseResult(text);
	if (Result.isFailure(parsed)) {
		return Result.fail(parsed.failure);
	}
	const doc = parsed.success;
	if (doc.diagnostics.length > 0) {
		return Result.fail(new TomlModificationError({ diagnostic: doc.diagnostics[0] }));
	}
	return Result.succeed(buildSemanticIndex(doc.expressions));
};

// ── Facade ──────────────────────────────────────────────────────────────────

/**
 * Formats TOML text and modifies values at a path as byte-minimal edits that
 * leave comments and layout elsewhere untouched. Not instantiable.
 *
 * @example
 * ```ts
 * import { TomlFormat } from "@effected/toml";
 * import { Effect } from "effect";
 *
 * const formatted = TomlFormat.formatToString('  title="x"   #note\n[server]\nport=1');
 * // => 'title = "x" # note\n[server]\nport = 1\n'
 *
 * const program = Effect.gen(function* () {
 *   return yield* TomlFormat.modifyToString("[server]\nport = 1 # dev\n", ["server", "port"], 2);
 *   // => "[server]\nport = 2 # dev\n"
 * });
 * ```
 *
 * @remarks
 * `format`/`formatToString` are pure and total: malformed input yields no
 * edits rather than corrupting the document, and every edit derives from an
 * expression or value span, so bytes inside multi-line strings are
 * untouchable by construction. `modify`/`modifyToString` carry a real error
 * channel — {@link TomlParseError} when the source does not parse and
 * {@link TomlModificationError} for path-resolution and insertion-target
 * failures — and every document they produce reparses cleanly.
 *
 * @public
 */
export class TomlFormat {
	private constructor() {}

	/**
	 * Compute conservative formatting edits: one space around `=`, leading
	 * indentation stripped, trailing whitespace stripped with one space before
	 * a trailing `#`, one space after a non-empty `#` (unless it starts with
	 * space, tab or `!`), a single final newline, and — when
	 * `options.newline` is set — every newline normalized outside multi-line
	 * strings. Nothing else: no reordering, no blank-line collapsing, no value
	 * rewriting. `range` restricts edits to the expressions intersecting it.
	 * Non-mutating — apply with `TomlEdit.applyAll` (or use
	 * {@link TomlFormat.formatToString}). Pure and total.
	 *
	 * @param text - The TOML source to format.
	 * @param range - Optional sub-range; only edits whose expression intersects
	 *   it are returned.
	 * @param options - Optional {@link TomlFormattingOptions}.
	 * @returns The edits that bring `text` (or `range`) to canonical shape;
	 *   apply them with `TomlEdit.applyAll`.
	 */
	static format(text: string, range?: TomlRangeLike, options?: TomlFormattingOptions): ReadonlyArray<TomlEdit> {
		const tagged = computeFormatEdits(text, options);
		const filtered =
			range === undefined
				? tagged
				: tagged.filter(
						(edit) => Math.max(edit.exprOffset, range.offset) <= Math.min(edit.exprEnd, range.offset + range.length),
					);
		return filtered.map((edit) => TomlEdit.make({ offset: edit.offset, length: edit.length, content: edit.newText }));
	}

	/**
	 * Format `text` and apply the resulting edits in one step
	 * (`TomlEdit.applyAll ∘ format`). Pure and total.
	 *
	 * @param text - The TOML source to format.
	 * @param range - Optional sub-range; only edits whose expression intersects
	 *   it are applied.
	 * @param options - Optional {@link TomlFormattingOptions}.
	 * @returns The formatted text.
	 */
	static formatToString(text: string, range?: TomlRangeLike, options?: TomlFormattingOptions): string {
		return TomlEdit.applyAll(text, TomlFormat.format(text, range, options));
	}

	/**
	 * Compute the edits that replace, delete, or insert a value at `path`,
	 * synchronously — the primitive {@link TomlFormat.modify} is defined in
	 * terms of, so a synchronous host can call it without an Effect runtime.
	 * Paths resolve through the document's semantic view. Every segment but the
	 * last must resolve — intermediate tables are never auto-created. A
	 * `value` of `undefined` deletes: a key-value's whole line, an inline
	 * entry, or an array item, splicing separators. A new key inserts per the
	 * pinned placement rules: root keys land after the last root expression
	 * (before the first header), section keys after the section's last
	 * expression, dotted-table keys as dotted keys appended to the defining
	 * section; inline and implicitly created tables refuse. Inserted lines
	 * inherit the document's dominant newline unless `options.newline`
	 * overrides it. Every modified document reparses cleanly.
	 *
	 * @param text - The TOML source to modify.
	 * @param path - The location to set, replace or delete.
	 * @param value - The plain JavaScript value to write; `undefined` deletes the
	 *   target instead.
	 * @param options - Optional {@link TomlFormattingOptions}; `newline` overrides
	 *   the newline used for inserted lines.
	 * @returns A `Result` succeeding with the edits to apply (via
	 *   `TomlEdit.applyAll`), or failing with {@link TomlParseError} when the
	 *   source does not parse, or {@link TomlModificationError} when `path`
	 *   cannot be resolved or the insertion target is not allowed.
	 */
	static modifyResult(
		text: string,
		path: TomlPath,
		value: unknown,
		options?: TomlFormattingOptions,
	): Result.Result<ReadonlyArray<TomlEdit>, TomlParseError | TomlModificationError> {
		const failWith = (code: TomlErrorCodeRaw, message: string) => Result.fail(modificationError(text, code, message));
		if (path.length === 0) {
			return failWith("DottedKeyConflict", "an empty path does not address a value");
		}
		if (path.length > MAX_NESTING_DEPTH) {
			return failWith("NestingDepthExceeded", `path depth ${path.length} exceeds the ${MAX_NESTING_DEPTH} cap`);
		}
		const indexed = indexDocument(text);
		if (Result.isFailure(indexed)) {
			return Result.fail(indexed.failure);
		}
		const { root, sections } = indexed.success;
		const ctx: ModifyContext = { source: text, sections, nl: options?.newline ?? dominantNewline(text), path };
		let raw: Array<RawEdit>;
		try {
			let cursor: Cursor = { t: "table", table: root };
			for (let i = 0; i < path.length - 1; i++) {
				cursor = step(cursor, path[i]);
			}
			raw = terminal(cursor, path[path.length - 1], value, ctx);
		} catch (defect) {
			return Result.fail(toModificationError(text, defect));
		}
		return Result.succeed(
			raw.map((edit) => TomlEdit.make({ offset: edit.offset, length: edit.length, content: edit.newText })),
		);
	}

	/**
	 * Compute the edits that replace, delete, or insert a value at `path`.
	 * Defined in terms of {@link TomlFormat.modifyResult}, which carries the
	 * full contract — semantic path resolution, deletion splicing and the
	 * pinned insertion placement rules — behind a `TomlFormat.modify` span;
	 * synchronous callers can use that variant directly.
	 *
	 * @param text - The TOML source to modify.
	 * @param path - The location to set, replace or delete.
	 * @param value - The plain JavaScript value to write; `undefined` deletes the
	 *   target instead.
	 * @param options - Optional {@link TomlFormattingOptions}; `newline` overrides
	 *   the newline used for inserted lines.
	 * @returns An `Effect` that succeeds with the edits to apply (via
	 *   `TomlEdit.applyAll`), or fails with {@link TomlParseError} when the
	 *   source does not parse, or {@link TomlModificationError} when `path`
	 *   cannot be resolved or the insertion target is not allowed.
	 *
	 * @remarks
	 * The source is parsed through `TomlDocument.parseResult`, so this span no
	 * longer opens a nested `TomlDocument.parse` child span.
	 */
	static readonly modify = Effect.fn("effected.toml.TomlFormat.modify")(
		(text: string, path: TomlPath, value: unknown, options?: TomlFormattingOptions) =>
			Effect.fromResult(TomlFormat.modifyResult(text, path, value, options)),
		SpanSeal.seal,
	);

	/**
	 * Synchronous {@link TomlFormat.modifyToString}: modify `text` and apply the
	 * resulting edits in one step (`TomlEdit.applyAll ∘ modifyResult`),
	 * returning a `Result`. Inherits the {@link TomlFormat.modifyResult} error
	 * channel.
	 *
	 * @example
	 * ```ts
	 * import { TomlFormat } from "@effected/toml";
	 * import { Result } from "effect";
	 *
	 * const result = TomlFormat.modifyToStringResult("port = 3000 # dev\n", ["port"], 8080);
	 * if (Result.isSuccess(result)) {
	 *   console.log(result.success); // => "port = 8080 # dev\n"
	 * }
	 * ```
	 *
	 * @param text - The TOML source to modify.
	 * @param path - The location to set, replace or delete.
	 * @param value - The plain JavaScript value to write; `undefined` deletes the
	 *   target instead.
	 * @param options - Optional {@link TomlFormattingOptions}.
	 * @returns A `Result` succeeding with the modified text, or failing with
	 *   {@link TomlParseError} or {@link TomlModificationError}.
	 */
	static modifyToStringResult(
		text: string,
		path: TomlPath,
		value: unknown,
		options?: TomlFormattingOptions,
	): Result.Result<string, TomlParseError | TomlModificationError> {
		return Result.map(TomlFormat.modifyResult(text, path, value, options), (edits) => TomlEdit.applyAll(text, edits));
	}

	/**
	 * Modify `text` and apply the resulting edits in one step
	 * (`TomlEdit.applyAll ∘ modify`). Defined in terms of
	 * {@link TomlFormat.modifyToStringResult}; it opens its own span and no
	 * longer a nested `TomlFormat.modify` child span.
	 *
	 * @param text - The TOML source to modify.
	 * @param path - The location to set, replace or delete.
	 * @param value - The plain JavaScript value to write; `undefined` deletes the
	 *   target instead.
	 * @param options - Optional {@link TomlFormattingOptions}.
	 * @returns An `Effect` that succeeds with the modified text, or fails with
	 *   {@link TomlParseError} or {@link TomlModificationError}, as
	 *   {@link TomlFormat.modify} does.
	 */
	static readonly modifyToString = Effect.fn("effected.toml.TomlFormat.modifyToString")(
		(text: string, path: TomlPath, value: unknown, options?: TomlFormattingOptions) =>
			Effect.fromResult(TomlFormat.modifyToStringResult(text, path, value, options)),
		SpanSeal.seal,
	);

	/**
	 * Compute the one edit that inserts a new `[path]` table holding
	 * `entries`, synchronously — the primitive {@link TomlFormat.insertTable}
	 * is defined in terms of. Every byte of `text` is kept: the edit is a
	 * single zero-length insertion. `entries` render through the package's
	 * stringifier, so keys are quoted when they are not bare, nested plain
	 * objects become `[path.sub]` sections and arrays of plain objects
	 * `[[path.sub]]` sections.
	 *
	 * Placement: the new table goes after the last table in the deepest
	 * existing group it belongs to — the tables whose header path starts with
	 * its parent's path (the parent's own section, siblings and their
	 * descendants), or, when none exists, its grandparent's, and so on up to
	 * one segment; a parent created by dotted keys counts its defining
	 * section. With no group to join (a top-level table joins every header),
	 * it goes at the end of the document. Under an array of tables the header
	 * joins the last element, so only sections of that element count.
	 * `options.after` overrides the rule. The edit lands after the anchor
	 * section's attached trailing comments — a run of comment lines right
	 * after its last line, ended by a blank line or the end of the document;
	 * a run that runs straight into the next header belongs to that header and
	 * stays below the new table, unless `options.comments` is `"anchor"`,
	 * which attaches it to the anchor section so the new table goes after it
	 * — with one blank line each side, adding none where one is already there
	 * and none at the start of an empty document.
	 *
	 * Missing parents are fine: a header creates them. An implicitly created
	 * table (one only a longer header mentions) may be defined, as long as
	 * `entries` do not collide with what is already under it.
	 *
	 * @param text - The TOML source to insert into.
	 * @param path - The new table's key path: `["a", "b"]` writes `[a.b]`.
	 * @param entries - The table's contents, as a plain object.
	 * @param options - Optional {@link TomlInsertTableOptions}: `after` to name
	 *   the table to follow, `comments` to attach a comment run that touches
	 *   the next header to the table above it, `newline` to override the
	 *   inherited newline.
	 * @returns A `Result` succeeding with the one edit to apply (via
	 *   `TomlEdit.applyAll`), or failing with {@link TomlParseError} when the
	 *   source does not parse, or {@link TomlModificationError} when the table
	 *   is refused: `TableRedefined` (it exists), `ArrayOfTablesConflict` (an
	 *   array of tables has the name, or `after` precedes the element the path
	 *   joins), `DuplicateKey` (a key of that name holds a value, or an entry
	 *   collides with an implicit table's existing child), `DottedKeyConflict`
	 *   (a dotted-key table has the name, a parent holds a non-table value, an
	 *   empty path, or an `after` that names no table),
	 *   `InlineTableExtended` (a parent is an inline table),
	 *   `NestingDepthExceeded`, and the stringifier's `UnsupportedValue`,
	 *   `IntegerOutOfRange`, `CircularReference` and `LoneSurrogate`.
	 *
	 * @remarks
	 * The result is reparsed before it is returned, and the table is looked up
	 * at `path` in the decoded value, so a success is a document that parses
	 * with the table where it was asked for. A reparse failure (which no known
	 * input produces) fails as {@link TomlModificationError} with a diagnostic
	 * positioned in the OUTPUT text, not in `text`.
	 *
	 * @example
	 * ```ts
	 * import { TomlEdit, TomlFormat } from "@effected/toml";
	 * import { Result } from "effect";
	 *
	 * const text = "[server]\nport = 1\n# dev only\n\n[client]\n";
	 * const result = TomlFormat.insertTableResult(text, ["server", "tls"], { cert: "a.pem" });
	 * if (Result.isSuccess(result)) {
	 *   console.log(TomlEdit.applyAll(text, result.success));
	 *   // => '[server]\nport = 1\n# dev only\n\n[server.tls]\ncert = "a.pem"\n\n[client]\n'
	 * }
	 * ```
	 */
	static insertTableResult(
		text: string,
		path: ReadonlyArray<string>,
		entries: Readonly<Record<string, unknown>>,
		options?: TomlInsertTableOptions,
	): Result.Result<ReadonlyArray<TomlEdit>, TomlParseError | TomlModificationError> {
		const failWith = (code: TomlErrorCodeRaw, message: string) => Result.fail(modificationError(text, code, message));
		const after = options?.after;
		if (path.length === 0) {
			return failWith("DottedKeyConflict", "an empty path names no table");
		}
		if (after !== undefined && after.length === 0) {
			return failWith("DottedKeyConflict", "after: an empty path names no table");
		}
		const longest = Math.max(path.length, after?.length ?? 0);
		if (longest > MAX_NESTING_DEPTH) {
			return failWith("NestingDepthExceeded", `path depth ${longest} exceeds the ${MAX_NESTING_DEPTH} cap`);
		}
		const indexed = indexDocument(text);
		if (Result.isFailure(indexed)) {
			return Result.fail(indexed.failure);
		}
		const { root, sections } = indexed.success;
		const nl = options?.newline ?? dominantNewline(text);
		let raw: RawEdit;
		try {
			raw = insertTableEdit(text, path, entries, after, options?.comments ?? "next", nl, root, sections);
		} catch (defect) {
			return Result.fail(toModificationError(text, defect));
		}
		const edit = TomlEdit.make({ offset: raw.offset, length: raw.length, content: raw.newText });
		const out = TomlEdit.applyAll(text, [edit]);
		const reparsed = Toml.parseResult(out);
		if (Result.isFailure(reparsed)) {
			return Result.fail(new TomlModificationError({ diagnostic: reparsed.failure.diagnostics[0] }));
		}
		const landed = landedTable(reparsed.success, path);
		if (landed === undefined || !Object.keys(entries).every((key) => Object.hasOwn(landed, key))) {
			return failWith("DottedKeyConflict", `the inserted table did not land at "${path.join(".")}"`);
		}
		return Result.succeed([edit]);
	}

	/**
	 * Compute the one edit that inserts a new `[path]` table holding
	 * `entries`. Defined in terms of {@link TomlFormat.insertTableResult},
	 * which carries the full contract — the placement rule, the `after`
	 * override, the refusals and the reparse proof — behind a
	 * `TomlFormat.insertTable` span.
	 *
	 * @param text - The TOML source to insert into.
	 * @param path - The new table's key path: `["a", "b"]` writes `[a.b]`.
	 * @param entries - The table's contents, as a plain object.
	 * @param options - Optional {@link TomlInsertTableOptions}.
	 * @returns An `Effect` that succeeds with the one edit to apply, or fails
	 *   with {@link TomlParseError} or {@link TomlModificationError}, as
	 *   {@link TomlFormat.insertTableResult} does.
	 */
	static readonly insertTable = Effect.fn("effected.toml.TomlFormat.insertTable")(
		(
			text: string,
			path: ReadonlyArray<string>,
			entries: Readonly<Record<string, unknown>>,
			options?: TomlInsertTableOptions,
		) => Effect.fromResult(TomlFormat.insertTableResult(text, path, entries, options)),
		SpanSeal.seal,
	);

	/**
	 * Synchronous {@link TomlFormat.insertTableToString}: insert the table and
	 * apply the edit in one step (`TomlEdit.applyAll ∘ insertTableResult`).
	 *
	 * @param text - The TOML source to insert into.
	 * @param path - The new table's key path.
	 * @param entries - The table's contents, as a plain object.
	 * @param options - Optional {@link TomlInsertTableOptions}.
	 * @returns A `Result` succeeding with the new text, or failing with
	 *   {@link TomlParseError} or {@link TomlModificationError}.
	 */
	static insertTableToStringResult(
		text: string,
		path: ReadonlyArray<string>,
		entries: Readonly<Record<string, unknown>>,
		options?: TomlInsertTableOptions,
	): Result.Result<string, TomlParseError | TomlModificationError> {
		return Result.map(TomlFormat.insertTableResult(text, path, entries, options), (edits) =>
			TomlEdit.applyAll(text, edits),
		);
	}

	/**
	 * Insert the table and apply the edit in one step
	 * (`TomlEdit.applyAll ∘ insertTable`). Defined in terms of
	 * {@link TomlFormat.insertTableToStringResult}.
	 *
	 * @param text - The TOML source to insert into.
	 * @param path - The new table's key path.
	 * @param entries - The table's contents, as a plain object.
	 * @param options - Optional {@link TomlInsertTableOptions}.
	 * @returns An `Effect` that succeeds with the new text, or fails with
	 *   {@link TomlParseError} or {@link TomlModificationError}.
	 */
	static readonly insertTableToString = Effect.fn("effected.toml.TomlFormat.insertTableToString")(
		(
			text: string,
			path: ReadonlyArray<string>,
			entries: Readonly<Record<string, unknown>>,
			options?: TomlInsertTableOptions,
		) => Effect.fromResult(TomlFormat.insertTableToStringResult(text, path, entries, options)),
		SpanSeal.seal,
	);
}
