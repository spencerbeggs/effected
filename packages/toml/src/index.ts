/**
 * Zero-dependency TOML 1.1.0 parsing, editing and formatting as Effect schemas.
 *
 * Parse TOML into values or a lossless document, stringify, compute
 * comment-preserving edits, format, modify by path, insert a table and visit
 * as a `Stream` — all pure (no IO), with every failure built from one
 * structured diagnostic, never a collapsed string reason or a defect.
 *
 * @example
 * ```ts
 * import { Toml } from "@effected/toml";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({ port: Schema.Number });
 * const ConfigFromString = Toml.schemaFromString(Config);
 *
 * const program = Effect.gen(function* () {
 *   const config = yield* Schema.decodeUnknownEffect(ConfigFromString)("port = 3000 # dev\n");
 *   return config; // { port: 3000 }
 * });
 * ```
 *
 * @packageDocumentation
 */

/** TOML text to a value and a value to TOML text: parsing, stringifying and the string codecs. */
export * as Toml from "./Toml.js";
/** TOML's four date-time types as calendar-checked value objects. */
export * as TomlDateTime from "./TomlDateTime.js";
/** The diagnostic every stage reports through, the error codes of each stage, and the option that leaves quoted source out of a rendered line. */
export * as TomlDiagnostic from "./TomlDiagnostic.js";
/** The lossless document: byte-exact text, its linear CST, and semantic violations as data. */
export * as TomlDocument from "./TomlDocument.js";
/** The text edit, the range and the path an edit entry point takes, and what applies edits. */
export * as TomlEdit from "./TomlEdit.js";
/** Edits to TOML text that keep its comments: formatting its white space, setting or deleting a value at a path, and inserting a table. */
export * as TomlFormat from "./TomlFormat.js";
/** The linear CST: the expressions that tile a document's source and the value nodes they hold. */
export * as TomlNode from "./TomlNode.js";
/** A `Stream` of typed events over TOML text in document order, without building a value. */
export * as TomlVisitor from "./TomlVisitor.js";
