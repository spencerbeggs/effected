import * as MarkdownNode from "@effected/markdown/MarkdownNode";
import * as MarkdownStringify from "@effected/markdown/MarkdownStringify";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";

/**
 * A heading level GitHub renders, `1` through `6`.
 *
 * @public
 */
export type GitHubHeadingDepth = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Options for {@link GitHubMarkdown.list}.
 *
 * @public
 */
export interface GitHubListOptions {
	/** Render `1.`-numbered items instead of bullets. */
	readonly ordered?: boolean | undefined;
}

/**
 * The row-schema constraint {@link GitHubMarkdown.tableFor} accepts: any
 * schema exposing a struct field map — `Schema.Struct` and `Schema.Class`
 * both qualify.
 *
 * @public
 */
export type GitHubRowSchema = Schema.Constraint & { readonly fields: Schema.Struct.Fields };

/**
 * The field keys of a row schema whose column REQUIRES an explicit
 * `format`: fields whose encoded side is not a string (their codec has no
 * string projection to borrow), and fields whose encoding needs services
 * (a sync cell render cannot provide them).
 *
 * @public
 */
export type GitHubSchemaTableFormatRequiredKeys<Fields extends Schema.Struct.Fields> = {
	[K in keyof Fields]: [Fields[K]["Encoded"]] extends [string | undefined]
		? [Fields[K]["EncodingServices"]] extends [never]
			? never
			: K
		: K;
}[keyof Fields];

/**
 * Per-column configuration for {@link GitHubMarkdown.tableFor}.
 *
 * @public
 */
export interface GitHubSchemaTableColumn<Value> {
	/**
	 * The column header, overriding the field schema's `title` annotation
	 * and the field-name fallback. Pre-rendered markdown, like every cell.
	 */
	readonly header?: string | undefined;
	/**
	 * Render a cell from the decoded field value instead of encoding it
	 * through the field's codec. Required — by type — for a field whose
	 * encoded side is not a string.
	 */
	readonly format?: ((value: Value) => string) | undefined;
}

/**
 * {@link GitHubSchemaTableColumn} with the `format` obligation discharged —
 * the entry shape a non-string-encoded field demands.
 *
 * @public
 */
export interface GitHubSchemaTableFormattedColumn<Value> extends GitHubSchemaTableColumn<Value> {
	readonly format: (value: Value) => string;
}

/**
 * The per-field column map for {@link GitHubMarkdown.tableFor}: entries are
 * optional except where the field's encoded side is not a string, where the
 * entry — and its `format` — are required.
 *
 * @public
 */
export type GitHubSchemaTableColumns<Fields extends Schema.Struct.Fields> = {
	readonly [K in GitHubSchemaTableFormatRequiredKeys<Fields>]: GitHubSchemaTableFormattedColumn<
		Exclude<Fields[K]["Type"], undefined>
	>;
} & {
	readonly [K in Exclude<keyof Fields, GitHubSchemaTableFormatRequiredKeys<Fields>>]?: GitHubSchemaTableColumn<
		Exclude<Fields[K]["Type"], undefined>
	>;
};

/**
 * Options for {@link GitHubMarkdown.tableFor}. The whole bag is optional
 * exactly when every field's encoded side is a string; one field without a
 * string projection makes `columns` — and the entry carrying its `format` —
 * required.
 *
 * @public
 */
export type GitHubSchemaTableOptions<Fields extends Schema.Struct.Fields> = [
	GitHubSchemaTableFormatRequiredKeys<Fields>,
] extends [never]
	? { readonly columns?: GitHubSchemaTableColumns<Fields> | undefined }
	: { readonly columns: GitHubSchemaTableColumns<Fields> };

/**
 * A renderer minted by {@link GitHubMarkdown.tableFor}: columns are fixed by
 * the schema, rows are supplied at each render.
 *
 * @public
 */
export interface GitHubSchemaTable<Row> {
	/**
	 * Render the current rows as a GFM table. Pure and repeatable — identical
	 * rows produce identical output, so re-rendering from changed state is
	 * just calling it again.
	 */
	render(rows: ReadonlyArray<Row>): string;
}

/** The runtime view of a column after the type-level obligations are erased. */
interface ColumnRuntime {
	readonly key: string;
	readonly header: string;
	readonly cell: (value: unknown) => string;
}

/**
 * A block node whose value passes through the serializer verbatim, which is
 * exactly how a pre-rendered markdown fragment must travel: GFM structure
 * around it is escaped, the fragment itself is not.
 */
const passthrough = (value: string): MarkdownNode.Html => MarkdownNode.Html.make({ value });

/**
 * Serialize a tree the writer built itself.
 *
 * @remarks
 * `MarkdownStringify.stringifyResult` is total over every tree this module can
 * construct — its only failure is the hardening nesting-depth guard (cap
 * 256) — so the impossible arm is a defect, **not** a silent fallback to
 * unescaped string joining.
 *
 * What makes the guard unreachable is not that these trees are small; it is
 * that **their depth does not depend on input**. A fragment handed to a
 * member always becomes a **leaf**, never a subtree: the composition members
 * (`table`, `list`, `link`) wrap it in a single `passthrough` node, and the
 * content members (`code`, `codeBlock`) carry it as a node's `value` string.
 * Either way nothing re-parses a fragment into child nodes, so a composition
 * nests strings rather than nodes and the deepest tree the writer can build
 * is a table's five levels, whatever it is handed. Pinned by
 * `__test__/GitHubMarkdown.test.ts`, which nests the writer's own output a
 * thousand deep — four times the cap — and still renders.
 *
 * Keep that property when adding a member: a member that accepts a *node*, or
 * that re-parses a fragment into one, makes depth input-dependent and this
 * whole argument — and the no-wrapping guidance on the class — collapses.
 */
const render = (root: MarkdownNode.Root): string =>
	Result.getOrThrow(MarkdownStringify.stringifyResult(root)).trimEnd();

const block = (node: MarkdownNode.Root["children"][number]): string =>
	render(MarkdownNode.Root.make({ children: [node] }));

/** Each character as a numeric character reference, which Markdown decodes back to the character and reads as text. */
const references = (chars: string): string => Array.from(chars, (char) => `&#${char.codePointAt(0)};`).join("");

/**
 * One line of {@link GitHubMarkdown.text}: the serializer's own text escaping, which writes a `\r` as `&#13;`, plus
 * the two things it leaves to context. Whitespace at either end becomes references: the serializer protects an edge
 * space or tab, but a paragraph strips every whitespace `String.prototype.trim` does (U+00A0, U+3000, `\v` and `\f`
 * among them), and so does {@link render}'s `trimEnd`. And a `#` run ending the line is escaped, since a heading
 * reads one as its closing sequence.
 */
const textLine = (line: string): string => {
	// Trims and a scan rather than regexes anchored at the end, which retry from every position and are quadratic
	// in a long run of whitespace or `#`: this text is untrusted.
	const start = line.length - line.trimStart().length;
	const core = line.trim();
	const lead = line.slice(0, start);
	const trail = line.slice(start + core.length);
	const escaped =
		core === "" ? "" : block(MarkdownNode.Paragraph.make({ children: [MarkdownNode.Text.make({ value: core })] }));
	let hashes = escaped.length;
	while (hashes > 0 && escaped[hashes - 1] === "#") hashes -= 1;
	const before = escaped[hashes - 1];
	const closing = hashes < escaped.length && (before === undefined || before === " " || before === "\t");
	const closed = closing ? `${escaped.slice(0, hashes)}\\${escaped.slice(hashes)}` : escaped;
	return `${references(lead)}${closed}${references(trail)}`;
};

/**
 * The fluent markdown writer for GitHub surfaces — PR comments, check-run
 * summaries, job summaries.
 *
 * @remarks
 * Every member takes **pre-rendered markdown** (links, emphasis, emoji — the
 * caller's fragments pass through verbatim) and returns a `string`, so
 * compositions read as plain string assembly. What the writer owns is the
 * *structure*: wherever a fragment could break the construct around it, the
 * output goes through `@effected/markdown`'s node classes and serializer
 * rather than string joining. A table cell carrying `>=1 || <2` renders with
 * its pipes escaped instead of shifting every column after it; a code block
 * whose content contains a fence gets a longer fence; inline code containing
 * a backtick gets a wider delimiter; a URL containing spaces or parentheses
 * is angle-bracketed.
 *
 * This module is the package's **only** importer of `@effected/markdown`, so
 * an action that never renders markdown never links the engine.
 *
 * **Renders cannot fail, so do not `Effect.try`-wrap them.** The serializer's
 * single failure mode is a nesting-depth guard, and no input can reach it: a
 * fragment handed to a member becomes a leaf — a passthrough node or a node's
 * `value` string — never a parsed subtree, so a composition nests strings
 * rather than nodes and the tree's depth is fixed by the construct, not by
 * what it is handed. A test nests the writer's own output a thousand deep and
 * still renders. Wrapping is boilerplate that also widens the catch to
 * anything else thrown inside the builder — a reporting surface degrading for
 * reasons it did not intend.
 *
 * Two exceptions, both in {@link GitHubMarkdown.tableFor} and neither in the
 * serializer. Cells encode through the row schema, so a value smuggled past
 * the types throws its `SchemaError`; and a column's own `format` function is
 * called directly, so its totality is the caller's to guarantee. Well-typed
 * rows through the default codec are total.
 *
 * @example
 * ```ts
 * import { GitHubMarkdown } from "@effected/github-actions";
 *
 * const body = [
 *   GitHubMarkdown.heading("Release Validation"),
 *   GitHubMarkdown.table(["Check", "Outcome"], [["build", "✅ passed"]]),
 *   GitHubMarkdown.details("Logs", GitHubMarkdown.codeBlock(log, "text")),
 * ].join("\n\n");
 * ```
 *
 * @public
 */
export class GitHubMarkdown {
	private constructor() {}

	/**
	 * A GFM table.
	 *
	 * @remarks
	 * Cells are pre-rendered markdown; the serializer escapes the pipes GFM
	 * would otherwise read as column breaks. Rows shorter than the header are
	 * padded with empty cells rather than shifting.
	 */
	static table(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string {
		// A raw newline inside a cell terminates the GFM row — the same
		// corruption class the pipe escaping exists to prevent, reachable
		// through a multi-line `format` result or a multi-line value. GitHub
		// renders `<br>` inside a cell, so line structure survives inline.
		const inline = (value: string): string => value.replace(/\r?\n/g, "<br>");
		const cells = (values: ReadonlyArray<string>): MarkdownNode.TableRow =>
			MarkdownNode.TableRow.make({
				children: Array.from({ length: headers.length }, (_, index) =>
					MarkdownNode.TableCell.make({ children: [passthrough(inline(values[index] ?? ""))] }),
				),
			});
		return block(MarkdownNode.Table.make({ children: [cells(headers), ...rows.map(cells)] }));
	}

	/**
	 * A GFM table whose columns are defined ONCE by a row schema.
	 *
	 * @remarks
	 * The schema is the single authority for the table's shape: column order
	 * is field declaration order, each header is the field's `title`
	 * annotation (fall back: the property name, overridable per column), and
	 * each cell is the field value's **encoded** string form — a branded or
	 * typed field projects through its own codec, so the vocabulary lives
	 * with the schema instead of being respelled at every call site, and a
	 * row cannot transpose columns because it is a typed object, not a
	 * positional array.
	 *
	 * A field whose encoded side is not a string has no string projection to
	 * borrow; the type of `options` makes its column's `format` — and
	 * therefore `columns` and `options` themselves — required. An absent or
	 * `undefined` optional field renders as an empty cell without consulting
	 * codec or formatter.
	 *
	 * The renderer is a pure value: `render` maps current rows through
	 * {@link GitHubMarkdown.table}, so escaping is inherited and identical
	 * rows produce identical output. Rows are already-decoded values of the
	 * schema's type, so encoding them is total in practice; a value smuggled
	 * past the types throws the codec's `SchemaError` as a defect, **not** a
	 * silent fallback.
	 *
	 * This is the **only** member where a throw is reachable at runtime, and
	 * neither route is the serializer — see the no-wrapping remark on
	 * {@link GitHubMarkdown}. There are two:
	 *
	 * - the **codec**, for a value smuggled past the types. A caller holding
	 *   only well-typed rows (the normal case, and what the types express)
	 *   needs no wrapping; a caller feeding rows decoded from somewhere
	 *   untyped should decode through the schema rather than guard the render.
	 * - a column's own **`format`** function, which is called directly and
	 *   bypasses the codec entirely. Nothing here can make user code total, so
	 *   a `format` that can throw makes its render able to throw — keep
	 *   formatters total, or guard at the formatter rather than the render.
	 *
	 * Only string-keyed fields become columns; symbol keys are not
	 * enumerable table columns.
	 *
	 * @example
	 * ```ts
	 * import { GitHubMarkdown } from "@effected/github-actions";
	 * import { Schema } from "effect";
	 *
	 * const CheckRow = Schema.Struct({
	 *   name: Schema.String.annotate({ title: "Check" }),
	 *   outcome: Schema.Literals(["passed", "failed"]),
	 * });
	 * const checks = GitHubMarkdown.tableFor(CheckRow);
	 * const body = checks.render([{ name: "build", outcome: "passed" }]);
	 * ```
	 */
	static tableFor<S extends GitHubRowSchema>(
		schema: S,
		...options: [GitHubSchemaTableFormatRequiredKeys<S["fields"]>] extends [never]
			? [options?: GitHubSchemaTableOptions<S["fields"]>]
			: [options: GitHubSchemaTableOptions<S["fields"]>]
	): GitHubSchemaTable<S["Type"]> {
		const overrides = (options[0]?.columns ?? {}) as Record<string, GitHubSchemaTableColumn<unknown> | undefined>;
		const columns: ReadonlyArray<ColumnRuntime> = Object.keys(schema.fields).map((key) => {
			const field = schema.fields[key] as Schema.Constraint;
			const column = overrides[key];
			// The caller's `format` wins; otherwise the field's own encoder renders
			// the cell (an encoder yielding nothing is an empty cell). Built once
			// per column, not per cell — this is the one path that renders in a loop.
			const encode = Schema.encodeSync(field as Schema.ConstraintEncoder<string | undefined>);
			const project: (value: unknown) => string = column?.format ?? ((value) => encode(value) ?? "");
			return {
				key,
				header: column?.header ?? SchemaAST.resolveTitle(field.ast) ?? key,
				cell: (value: unknown): string => (value === undefined ? "" : project(value)),
			};
		});
		const headers = columns.map((column) => column.header);
		return {
			render: (rows: ReadonlyArray<S["Type"]>): string =>
				GitHubMarkdown.table(
					headers,
					rows.map((row) => columns.map((column) => column.cell((row as Record<string, unknown>)[column.key]))),
				),
		};
	}

	/** An ATX heading; the level defaults to `2`. */
	static heading(text: string, level: GitHubHeadingDepth = 2): string {
		return `${"#".repeat(level)} ${text}`;
	}

	/**
	 * Plain text, made inert: the returned fragment renders as exactly the
	 * characters given, wherever inline content goes.
	 *
	 * @remarks
	 * For text from somewhere untrusted (a key from a plan, a path, a branch
	 * name) that goes into a paragraph, a {@link GitHubMarkdown.heading}, a
	 * {@link GitHubMarkdown.list} item, a {@link GitHubMarkdown.table} cell or a
	 * {@link GitHubMarkdown.link}'s text. Nothing in it is read as Markdown or
	 * HTML: no emphasis, link, image, footnote, raw HTML tag or comment, entity,
	 * code span, strikethrough, table pipe, URL autolink, and no heading, list,
	 * quote or rule marker at a line start. The escaping is
	 * `@effected/markdown`'s own for a text node, with the two things it leaves
	 * to context added: whitespace at either end is spelled as character
	 * references, since a paragraph, heading or cell would strip it, and a
	 * trailing `#` run is escaped, since a heading would read it as a closing
	 * sequence.
	 *
	 * Each line ending becomes a numeric character reference (`\n` is `&#10;`
	 * and `\r` is `&#13;`), so the fragment is always one line and stays inside
	 * a heading, list item or cell. The text keeps the character, and a browser
	 * shows it as a space.
	 *
	 * What it cannot make inert: an email address is still autolinked by GFM
	 * (the link's text is the characters given), and GitHub's own `@mention`,
	 * `#123` reference and `:emoji:` shortcode linking happens after Markdown,
	 * over the rendered text, where no Markdown escape reaches. Put text that
	 * must not link in {@link GitHubMarkdown.code}. A NUL renders as U+FFFD, as
	 * Markdown requires.
	 *
	 * It keeps every character it is given, invisible ones included, so a name
	 * a reader must read exactly (a key from an untrusted document, where `id`
	 * and `i` + U+200B + `d` differ) belongs in
	 * `GitHubMarkdown.code(CommandNeutralizer.quote(name))` instead: one line of
	 * visible characters, in a span GitHub does not link.
	 *
	 * @example
	 * ```ts
	 * import { GitHubMarkdown } from "@effected/github-actions";
	 *
	 * GitHubMarkdown.heading(`Plan ${GitHubMarkdown.text("<img src=x>")} failed`);
	 * // => "## Plan \\<img src=x> failed"
	 * ```
	 */
	static text(value: string): string {
		return value.split("\n").map(textLine).join("&#10;");
	}

	/** A link. URLs the destination cannot carry raw are angle-bracketed. */
	static link(text: string, url: string): string {
		return block(
			MarkdownNode.Paragraph.make({ children: [MarkdownNode.Link.make({ url, children: [passthrough(text)] })] }),
		);
	}

	/**
	 * Inline code. Content containing backticks widens the delimiter.
	 *
	 * @remarks
	 * A line ending in `text` (a line feed, a carriage return, or the pair)
	 * becomes a space, which is how Markdown renders a line ending inside a code
	 * span. The span is then safe in a
	 * {@link GitHubMarkdown.table} cell, where a kept line ending would become a
	 * `<br>` that GitHub shows as text inside code.
	 *
	 * It escapes no invisible character. For an untrusted name, pass it through
	 * `CommandNeutralizer.quote` first, which spells each one as a `\uXXXX`
	 * escape and keeps the result to one line.
	 */
	static code(text: string): string {
		return block(
			MarkdownNode.Paragraph.make({
				children: [MarkdownNode.InlineCode.make({ value: text.replace(/\r\n|\r|\n/g, " ") })],
			}),
		);
	}

	/** A fenced code block. Content containing a fence lengthens the fence. */
	static codeBlock(content: string, language?: string): string {
		// The explicit fenceChar keeps a language-less block FENCED: without it
		// the serializer falls back to an indented code block, which GitHub
		// renders but which cannot be copy-pasted around other markdown safely.
		return block(
			MarkdownNode.Code.make({
				value: content,
				fenceChar: "`",
				...(language === undefined || language === "" ? {} : { lang: language }),
			}),
		);
	}

	/**
	 * A list of pre-rendered markdown items.
	 *
	 * @remarks
	 * A multi-line item is indented onto continuation lines, so it stays part
	 * of its bullet instead of terminating the list.
	 */
	static list(items: ReadonlyArray<string>, options?: GitHubListOptions): string {
		const ordered = options?.ordered ?? false;
		return block(
			MarkdownNode.List.make({
				ordered,
				...(ordered ? { start: 1 } : {}),
				children: items.map((item) => MarkdownNode.ListItem.make({ children: [passthrough(item)] })),
			}),
		);
	}

	/**
	 * A collapsible `<details>` block.
	 *
	 * @remarks
	 * mdast has no details node, so this is the one construct the writer emits
	 * as raw HTML. The blank lines around `body` are what make GitHub render
	 * the markdown inside it; `summary` is HTML context — markdown is **not**
	 * rendered there, so bold a summary with `<strong>`, not `**`.
	 */
	static details(summary: string, body: string): string {
		return `<details>\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;
	}

	/**
	 * Pre-rendered markdown, passed through by name.
	 *
	 * @remarks
	 * The identity function, deliberately: every writer member already treats
	 * its fragments as markdown, so `raw` adds no behavior — it adds the
	 * *statement* that a value is already rendered. Use it where a fragment
	 * from elsewhere enters a composition and a reader would otherwise wonder
	 * whether it still needs escaping. Prefer it to `Html.make`, which passes
	 * markdown through correctly but announces the wrong intent.
	 */
	static raw(markdown: string): string {
		return markdown;
	}
}
