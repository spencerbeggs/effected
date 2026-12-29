/**
 * Zero-dependency TOML 1.1.0 parsing and stringification as Effect schemas.
 *
 * @remarks
 * {@link Toml} is the value-level facade (`parse`/`stringify` and the schema
 * factories); {@link TomlDiagnostic} is the structured diagnostic every
 * failure carries; the `TomlNode` classes are the lossless linear CST; the
 * four `TomlDateTime` classes model TOML's date-time types. All fallible
 * entry points — parse, stringify and the codec directions — carry typed
 * errors built from {@link TomlDiagnostic}, never a collapsed string reason
 * or an unhandled defect on malformed or adversarial input.
 *
 * @packageDocumentation
 */

export type { TomlBoundCodec } from "./Toml.js";
export { Toml, TomlParseError, TomlStringifyError, TomlStringifyOptions } from "./Toml.js";
export { TomlLocalDate, TomlLocalDateTime, TomlLocalTime, TomlOffsetDateTime } from "./TomlDateTime.js";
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
