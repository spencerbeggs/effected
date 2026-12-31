/**
 * Markdown serialization without the parser: `stringify` and `stringifyResult`, their options and the error they fail
 * with.
 *
 * @remarks
 * For a bundle that only EMITS markdown, building a tree from the node classes of `MarkdownNode` and serializing it,
 * import this module and `MarkdownNode` by their subpaths. Nothing they reach loads the block pass, the inline pass
 * or the HTML entity table, so a bundler leaves all three out. The bytes are exactly those of `Markdown.stringify`,
 * which calls these functions, and the canonical form documented on {@link Markdown.stringifyResult} is the same
 * published commitment here.
 *
 * @packageDocumentation
 */

// The serializer's home: `Markdown.stringify` and `Markdown.stringifyResult`
// call it.
//
// Its import graph is load-bearing and pinned by
// `__test__/stringify-entry.test.ts`: it must never reach `Markdown.ts`,
// `MarkdownDocument.ts`, the block or inline passes, or the entity table.
// The stringifier's escape set reads the entity GRAMMAR from the
// `internal/grammar.ts` leaf for exactly that reason.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { isGuardExceeded } from "./internal/carriers.js";
import type { FlowContent, Root } from "./internal/node.js";
import { stringifyBlocks } from "./internal/stringify.js";
import { assertWithinNestingDepth } from "./internal/treeDepth.js";
import * as MarkdownDiagnostic from "./MarkdownDiagnostic.js";
import * as MarkdownTransform from "./MarkdownTransform.js";

/**
 * Options for `stringify` and `stringifyResult` (and the `Markdown`
 * functions of the same names).
 *
 * @public
 */
export interface Options {
	/**
	 * Ignore fidelity fields (marker characters, fence style, heading
	 * spelling) and emit the canonical form. Defaults to `false`, which honours
	 * them.
	 */
	readonly canonical?: boolean;
}

/**
 * Stringify failure: the {@link MarkdownDiagnostic.MarkdownDiagnostic} describing why the tree
 * was refused.
 *
 * @remarks
 * Serialization is total over parser-produced trees — the parser cannot
 * produce one that nests past the guard, because parsing it would have been
 * refused first. The only failures here are hardening-guard trips on
 * synthesized or decoded hostile trees, symmetric with `MarkdownParseError`'s
 * posture on parse. Stringify has no source text to derive positions from,
 * so the diagnostic's `line`/`character` are `0` and `offset` carries
 * whatever the offending node's position claimed.
 *
 * @public
 */
export class MarkdownStringifyError extends Schema.TaggedError<MarkdownStringifyError>()("MarkdownStringifyError", {
	diagnostic: MarkdownDiagnostic.MarkdownDiagnostic,
}) {
	override get message(): string {
		const { code, message } = this.diagnostic;
		return `Markdown stringify failed: ${code} ${message}`;
	}
}

/**
 * Serialize a {@link MarkdownNode.Root} tree, or a single {@link MarkdownNode.(FlowContent:type)} node,
 * to canonical markdown, synchronously, as a `Result`.
 *
 * @remarks
 * `Markdown.stringifyResult` calls this function:
 * the two are one implementation, so their bytes can never differ. The
 * canonical-form table, the single-flow-node rule, the `Code` indentation
 * default and the `canonical: true` option are documented on
 * `Markdown.stringifyResult`, and the canonical form is a published stability
 * commitment either way.
 *
 * Reach for this one when a bundle only emits markdown: this module does not
 * reach the parser, and `Markdown` does.
 *
 * @example
 * ```ts
 * import { MarkdownNode, MarkdownStringify } from "@effected/markdown";
 * import { Result } from "effect";
 *
 * const tree = MarkdownNode.Root.make({
 *   children: [MarkdownNode.Heading.make({ depth: 2, children: [MarkdownNode.Text.make({ value: "Usage" })] })],
 * });
 * console.log(Result.getOrThrow(MarkdownStringify.stringifyResult(tree))); // => "## Usage\n"
 * ```
 *
 * @param node - The document tree, or a single flow node, to serialize.
 * @param options - Optional {@link MarkdownStringify.Options}.
 * @returns A `Result` succeeding with markdown source, or failing with
 *   {@link MarkdownStringify.MarkdownStringifyError}.
 *
 * @public
 */
export const stringifyResult = (
	node: Root | FlowContent,
	options?: Options,
): Result.Result<string, MarkdownStringifyError> => {
	try {
		// One path: a lone flow node is serialized as the one-block list a
		// `Root` holding it would carry. No wrapper is constructed, so a node
		// fails or succeeds here exactly as it would inside a `Root`.
		// The canonicalizing walk is unguarded recursion; probe the depth
		// iteratively first so both paths fail typed at the same limit.
		if (options?.canonical === true) assertWithinNestingDepth(node);
		const source = options?.canonical === true ? MarkdownTransform.canonicalize(node) : node;
		return Result.succeed(stringifyBlocks(source.type === "root" ? source.children : [source]));
	} catch (caught) {
		if (isGuardExceeded(caught)) {
			return Result.fail(
				new MarkdownStringifyError({
					diagnostic: MarkdownDiagnostic.MarkdownDiagnostic.make({
						code: caught.reason,
						message: caught.message,
						offset: caught.offset,
						length: 0,
						line: 0,
						character: 0,
					}),
				}),
			);
		}
		throw caught;
	}
};

/**
 * Serialize a {@link MarkdownNode.Root} tree, or a single {@link MarkdownNode.(FlowContent:type)} node,
 * to canonical markdown. Defined in terms of {@link MarkdownStringify.stringifyResult} —
 * synchronous callers can use that variant directly.
 *
 * @remarks
 * `Markdown.stringify` calls this function, which carries the
 * `effected.markdown.Markdown.stringify` tracing span, so a trace reads the
 * same whichever of the two the caller used.
 *
 * **Fidelity fields must be set on the DECODED tree.** `Mdast.fromMdast`
 * admits spec mdast and strips everything outside it, so a `fenceChar`,
 * `headingStyle`, `markerChar` or `delimiter` placed on a plain mdast tree
 * before admission is silently dropped and the canonical default applies.
 * The exception is `Text`'s `escapeStyle`, which the boundary admits.
 *
 * @param node - The document tree, or a single flow node, to serialize.
 * @param options - Optional {@link MarkdownStringify.Options}; `canonical: true`
 *   discards fidelity fields.
 * @returns An `Effect` that succeeds with markdown source, or fails with
 *   {@link MarkdownStringify.MarkdownStringifyError}.
 *
 * @public
 */
export const stringify: (node: Root | FlowContent, options?: Options) => Effect.Effect<string, MarkdownStringifyError> =
	Effect.fn("effected.markdown.Markdown.stringify")(
		(node: Root | FlowContent, options?: Options) => Effect.fromResult(stringifyResult(node, options)),
		SpanSeal.seal,
	);
