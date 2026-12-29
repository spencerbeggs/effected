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
 * const ConfigFromString = Jsonc.schemaFromString(Config);
 *
 * const program = Effect.gen(function* () {
 *   const config = yield* Schema.decodeUnknownEffect(ConfigFromString)('{ "port": 3000 // dev\n }');
 *   return config; // { port: 3000 }
 * });
 * ```
 *
 * @see {@link https://effect.website | Effect}
 *
 * @packageDocumentation
 */

/** JSONC text to a value or an AST and a value to JSON text: parsing, stringifying, comment stripping, equality and the string codecs. */
export * as Jsonc from "./Jsonc.js";
/** The text edit, the range and the formatting options an edit entry point takes, and what applies edits. */
export * as JsoncEdit from "./JsoncEdit.js";
/** Canonical JSON text (RFC 8785) and SHA-256 content fingerprints over it. */
export * as JsoncFingerprint from "./JsoncFingerprint.js";
/** Edits to JSONC text that keep its comments: formatting its white space, and setting or deleting a value at a path. */
export * as JsoncFormat from "./JsoncFormat.js";
/** The JSONC AST: the node, its type vocabulary, and the path that names a place in a document. */
export * as JsoncNode from "./JsoncNode.js";
/** A lazy `Stream` of typed events over JSONC text, with no AST. */
export * as JsoncVisitor from "./JsoncVisitor.js";
