/**
 * A reference from one node to another, the rule for a node's identifier, and the
 * failure of an identifier that breaks it.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

/**
 * Indicates that a string is not usable as a JSON-LD node identifier: it is
 * empty, contains whitespace, or contains a control character.
 *
 * The rule behind this error is deliberately loose. An `@id` is an IRI in the
 * consumer's own namespace, and absolute IRIs, blank-node identifiers (`_:pkg`)
 * and relative or fragment forms are all legal JSON-LD. A stricter IRI grammar
 * would reject legal input in order to catch a typo, which is the wrong trade
 * for an identifier the consumer mints themselves.
 *
 * Identity is validated at graph assembly rather than at node construction, so
 * this error surfaces from `JsonLdDocument.buildResult` on the `E` channel — never as a
 * defect thrown out of a node's `make`.
 *
 * @public
 */
export class InvalidNodeIdError extends Schema.TaggedError<InvalidNodeIdError>()("InvalidNodeIdError", {
	/** The string that could not be used as an `@id`. */
	input: Schema.String,
}) {
	override get message(): string {
		return `Invalid JSON-LD node id: ${JSON.stringify(this.input)}`;
	}
}

/**
 * The identifier rule: non-empty, no whitespace, no control characters.
 *
 * @remarks
 * Written lookahead-free so that `Arbitrary.schema` derivation stays possible
 * for property tests.
 *
 * Control characters are excluded via `\p{Cc}` rather than a hand-written
 * `\u0000-\u001F\u007F` range. The property escape is both narrower to read and
 * strictly more correct: it also covers the C1 block (`U+0080`-`U+009F`), which
 * the explicit range silently admitted.
 */
const NODE_ID_PATTERN = /^[^\s\p{Cc}]+$/u;

/**
 * A JSON-LD node identifier: a non-empty string carrying no whitespace and no
 * control characters.
 *
 * Exported so a consumer can reuse the rule by identity rather than re-deriving
 * it. Node classes deliberately type their `@id` as a plain `Schema.String` and
 * defer the check to `JsonLdDocument.buildResult`, so a malformed identifier fails
 * through {@link NodeRef.InvalidNodeIdError} on the error channel instead of throwing
 * out of a constructor.
 *
 * @public
 */
export const NodeId = Schema.String.check(Schema.isPattern(NODE_ID_PATTERN));

/**
 * Anything carrying an `@id`. Every node class in this package satisfies it.
 *
 * @public
 */
export interface HasNodeId {
	readonly "@id": string;
}

/**
 * A reference from one node to another: the `{"@id": "…"}` form.
 *
 * Every node-valued property in this package holds a `NodeRef` rather than an
 * embedded node. The `@graph` form exists so that nodes are siblings addressed
 * by `@id`; embedding is the alternative serialization of the same
 * information, and supporting both would double the value space of every
 * node-valued property for no additional capability. A consumer who wants a
 * nested node gives it an `@id` and adds it to the graph.
 *
 * A reference to an `@id` that is not in the graph is **not** an error — it is
 * how a node points at something described on another page. `JsonLdDocument` reports
 * such references through its `danglingReferences` accessor so that a consumer
 * whose graph is meant to be closed can gate on them, and one whose graph is
 * deliberately open can ignore them.
 *
 * @example
 * ```ts
 * import { Person, NodeRef, TechArticle } from "@effected/schema-org";
 *
 * const author = Person.Person.make({ "@id": "https://example.com/#alice", name: "Alice" });
 * const article = TechArticle.TechArticle.make({
 * 	"@id": "https://example.com/docs#intro",
 * 	author: [NodeRef.to(author)],
 * });
 * ```
 *
 * @public
 */
export class NodeRef extends Schema.Class<NodeRef>("NodeRef")({
	/** The identifier of the referenced node. */
	"@id": Schema.String,
}) {}

/**
 * Builds a reference to a node you are already holding, or to a bare
 * identifier string.
 *
 * Total: it never throws and never validates. A malformed identifier is
 * reported by `JsonLdDocument.buildResult` along with every other identity problem,
 * so that the whole class of failure arrives typed and in one place rather
 * than as a throw at an arbitrary call site.
 *
 * @public
 */
export function to(target: string | HasNodeId): NodeRef {
	return NodeRef.make({ "@id": typeof target === "string" ? target : target["@id"] });
}

/**
 * Validates an identifier and returns a reference, or fails with
 * {@link NodeRef.InvalidNodeIdError}.
 *
 * The synchronous `Result` form is the primitive; {@link NodeRef.toChecked}
 * is its `Effect` twin.
 *
 * @public
 */
export function toCheckedResult(id: string): Result.Result<NodeRef, InvalidNodeIdError> {
	return isValidId(id)
		? Result.succeed(NodeRef.make({ "@id": id }))
		: Result.fail(new InvalidNodeIdError({ input: id }));
}

/**
 * The `Effect` twin of {@link NodeRef.toCheckedResult}, derived from it so the
 * two cannot drift.
 *
 * @public
 */
export const toChecked = Effect.fn("effected.schema_org.NodeRef.toChecked")(
	(id: string) => Effect.fromResult(toCheckedResult(id)),
	SpanSeal.seal,
);

/**
 * Whether a string is usable as an `@id`: non-empty, no whitespace, no
 * control characters.
 *
 * @public
 */
export function isValidId(id: string): boolean {
	return NODE_ID_PATTERN.test(id);
}
