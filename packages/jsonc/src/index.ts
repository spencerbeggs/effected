/**
 * Zero-dependency JSONC parsing, editing and formatting as Effect schemas.
 *
 * Parse JSONC into values or an AST, strip comments offset-preservingly,
 * compute byte-minimal edits, format, modify by path, visit as a `Stream`,
 * canonicalize and fingerprint — all pure (no IO), with a single aggregate
 * parse error and string→domain schema factories.
 *
 * @example
 * ```ts
 * import { Jsonc } from "@effected/jsonc";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({ port: Schema.Number });
 * const ConfigFromJsonc = Jsonc.schema(Config);
 *
 * const program = Effect.gen(function* () {
 *   const config = yield* Schema.decodeUnknownEffect(ConfigFromJsonc)('{ "port": 3000 // dev\n }');
 *   return config; // { port: 3000 }
 * });
 * ```
 *
 * @see {@link https://effect.website | Effect}
 *
 * @packageDocumentation
 */

export type { JsoncBoundCodec } from "./Jsonc.js";
export {
	Jsonc,
	JsoncParseError,
	JsoncParseErrorCode,
	JsoncParseErrorDetail,
	JsoncParseOptions,
	JsoncStringifyError,
	JsoncStringifyErrorCode,
	JsoncStringifyOptions,
} from "./Jsonc.js";
export type { JsoncFormattingOptionsLike } from "./JsoncEdit.js";
export { JsoncEdit, JsoncFormattingOptions, JsoncRange } from "./JsoncEdit.js";
/** Canonical JSON text (RFC 8785) and SHA-256 content fingerprints over it. */
export * as JsoncFingerprint from "./JsoncFingerprint.js";
export { JsoncFormatter } from "./JsoncFormatter.js";
export { JsoncModificationError, JsoncModifier, type JsoncModifyOptions } from "./JsoncModifier.js";
export { JsoncNode, JsoncNodeType, type JsoncPath, type JsoncSegment } from "./JsoncNode.js";
/** A lazy `Stream` of typed events over JSONC text, with no AST. */
export * as JsoncVisitor from "./JsoncVisitor.js";
