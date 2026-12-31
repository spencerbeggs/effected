// The block pass behind every public parse, with what it takes and what it
// fails with: the dialect, the parse options and `MarkdownParseError`. They
// sit here, behind Markdown.ts, because this pass constructs the error and
// MarkdownDocument.ts runs the same pass.
//
// Cycle firewall: the engine throws raw carriers (`GuardExceeded` from a
// hardening cap, `RawMarkdownError` for a fatal engine condition); this file
// materializes the diagnostic (deriving `line`/`character` from `offset`) and
// constructs the tagged error. Anything else that escapes the engine is a
// programmer error and is rethrown untouched: a defect, never a typed failure.

import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { BlockPassResult } from "./blockParser.js";
import { parseBlocks } from "./blockParser.js";
import { isGuardExceeded, isRawMarkdownError } from "./carriers.js";
import { MarkdownDiagnostic, fromRaw } from "./markdownDiagnostic.js";

/**
 * The markdown dialects the parser can be pointed at. `"gfm"` — CommonMark
 * 0.31.2 plus the GitHub extensions (tables, strikethrough, autolink
 * literals, task-list items, footnotes, and the tagfilter's output contract)
 * — is the default; `"commonmark"` opts out of every extension. A dialect is
 * a registry composition in the engine, so widening this union is additive
 * and never changes an existing dialect's behavior.
 *
 * @public
 */
export const Dialect = Schema.Literals(["commonmark", "gfm"]);

/**
 * The union of all markdown dialect string literals.
 *
 * @public
 */
export type Dialect = typeof Dialect.Type;

/**
 * Options controlling parse behavior: `dialect` (omitted, `"gfm"`),
 * `frontmatter` (omitted, `false` — capture is opt-in) and `bom` (omitted,
 * `"keep"`).
 *
 * @remarks
 * Frontmatter capture is OFF by default because it changes how a document
 * opening with `---` parses: CommonMark reads the fence document
 * `---\nfoo: bar\n---` as a thematic break and a setext heading, and that
 * spec-conformant reading must hold unless a consumer opts in. Enabled, the
 * engine captures `---`/`+++`/`---json` blocks at offset 0 into a raw
 * `Frontmatter` head node — decoding it is the frontmatter codec modules'
 * job. Parsed with the toggle off, such a document reports no frontmatter —
 * `MarkdownDocument.MarkdownDocument.hasFrontmatterBlock` tells "no block in the source"
 * apart from "parsed with capture off".
 *
 * `bom` is what to do with a leading byte order mark (U+FEFF). `"keep"`, the
 * default, reads it as an ordinary character, so a mark-led `# Title` is a
 * paragraph and offset 0 is not a frontmatter fence. `"skip"` steps over
 * exactly one leading mark before the first line, so the document parses as
 * its markless twin does; a second mark is an ordinary character. Every
 * offset, position and range in the result stays relative to the source as
 * passed, mark included: the mark is one UTF-16 code unit at offset 0, so a
 * skipped one puts the first content at offset 1, line 1, column 2 (LSP
 * character 1), and it belongs to no node, the root included.
 * `MarkdownDocument.parseResult` records whether it skipped one as the
 * document's `bom` field, as `FrontmatterSource.split` does. The phrasing
 * parsers read only `dialect`, as they ignore `frontmatter`.
 *
 * @public
 */
export class ParseOptions extends Schema.Class<ParseOptions>("MarkdownParseOptions")({
	dialect: Schema.optionalKey(Dialect),
	frontmatter: Schema.optionalKey(Schema.Boolean),
	bom: Schema.optionalKey(Schema.Literals(["keep", "skip"])),
}) {}

/**
 * Parse failure: the {@link MarkdownDiagnostic.MarkdownDiagnostic} describing why the document
 * was rejected.
 *
 * @remarks
 * CommonMark has no syntax errors — every string is a valid document — so
 * this error carries only hardening-guard trips (`NestingDepthExceeded`).
 * Recoverable oddities are diagnostics on {@link MarkdownDocument.MarkdownDocument}, not
 * failures. A malformed-looking document parses; a nesting bomb fails here
 * rather than crashing with a `RangeError`.
 *
 * The `message` renders the diagnostic's position 1-based
 * (`line + 1:character + 1`) for human readers — a CLI printing this string
 * shows the line/column a person counts in their editor. The structured
 * {@link MarkdownDiagnostic.MarkdownDiagnostic} `line`/`character` fields stay 0-based (LSP
 * convention); the offset applies to the rendered message only.
 *
 * @public
 */
export class MarkdownParseError extends Schema.TaggedError<MarkdownParseError>()("MarkdownParseError", {
	diagnostic: MarkdownDiagnostic,
}) {
	override get message(): string {
		const { code, line, character, message } = this.diagnostic;
		return `Markdown parse failed: ${code} at ${line + 1}:${character + 1} ${message}`;
	}
}

/**
 * The dialect an options object resolves to. The PUBLIC default — `"gfm"`,
 * a product decision — is spelled exactly once, here. The engine's own
 * `parseBlocks` default is `"commonmark"` and means something different: the
 * base dialect the registries compose on top of. Every public parse passes
 * this resolved value explicitly, so the two defaults never interact.
 */
export const dialectOf = (options?: ParseOptions): Dialect => options?.dialect ?? "gfm";

/**
 * Whether an options object opts into frontmatter capture. The default —
 * `false` — is spelled exactly once, here: capture changes how
 * a `---` at offset 0 parses, so the spec-conformant reading is the default
 * and frontmatter is the consumer's explicit choice.
 */
const frontmatterOf = (options?: ParseOptions): boolean => options?.frontmatter ?? false;

/**
 * Whether an options object asks to skip a leading byte order mark. The
 * default — `"keep"` — is spelled exactly once, here.
 */
const skipBomOf = (options?: ParseOptions): boolean => options?.bom === "skip";

/**
 * Run the block pass, converting the engine's raw carriers into a typed
 * {@link Markdown.MarkdownParseError} and letting everything else through as a defect.
 *
 * Shared by {@link Markdown.parseResult} and `MarkdownDocument.parseResult`
 * so the two entry points can never disagree about what is typed and what is
 * a defect.
 */
export const parsePassResult = (
	text: string,
	options?: ParseOptions,
): Result.Result<BlockPassResult, MarkdownParseError> => {
	try {
		return Result.succeed(parseBlocks(text, dialectOf(options), frontmatterOf(options), skipBomOf(options)));
	} catch (caught) {
		if (isGuardExceeded(caught)) {
			return Result.fail(
				new MarkdownParseError({
					diagnostic: fromRaw(text, {
						code: caught.reason,
						message: caught.message,
						offset: caught.offset,
						length: 0,
					}),
				}),
			);
		}
		if (isRawMarkdownError(caught)) {
			return Result.fail(new MarkdownParseError({ diagnostic: fromRaw(text, caught.diagnostic) }));
		}
		throw caught;
	}
};
