/**
 * YAML 1.2 parsing, editing, formatting and linting as Effect schemas.
 *
 * Parse YAML into values or into a document that keeps its AST and comments, stringify, compute comment-preserving
 * edits, format, modify by path, lint, and visit or tokenize as a `Stream` — all pure (no IO), with every failure
 * built from one structured diagnostic, never a collapsed string reason or a defect.
 *
 * Every position the package reports (a diagnostic, a token, a lint finding) is
 * `LineIndex.make(text).positionAt(offset)`, with `LineIndex` from `@effected/source`.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({ port: Schema.Number });
 * const ConfigFromString = Yaml.schemaFromString(Config);
 *
 * const program = Effect.gen(function* () {
 *   const config = yield* Schema.decodeUnknownEffect(ConfigFromString)("port: 3000 # dev\n");
 *   return config; // { port: 3000 }
 * });
 * ```
 *
 * @packageDocumentation
 */

/** YAML text to a value and a value to YAML text: parsing, stringifying, comment stripping, equality and the string codecs. */
export * as Yaml from "./Yaml.js";
/** The diagnostic every stage reports through, the error codes of each stage, and which of them abort a parse. */
export * as YamlDiagnostic from "./YamlDiagnostic.js";
/** The parsed document: its AST, directives, comments and framing, with recovered problems as data. */
export * as YamlDocument from "./YamlDocument.js";
/** The text edit, the range and the path an edit entry point takes, and what applies edits. */
export * as YamlEdit from "./YamlEdit.js";
/** Edits to YAML text that keep its comments: formatting it, and setting or deleting a value at a path. */
export * as YamlFormat from "./YamlFormat.js";
/** Linting YAML text with built-in and custom rules, applying their fixes, and inferring a config from the style a text already has. */
export * as YamlLint from "./YamlLint.js";
/** The AST: the node classes, their union and the vocabularies of the styles they are written in. */
export * as YamlNode from "./YamlNode.js";
/** The positioned token, and YAML text as an array or a `Stream` of them. */
export * as YamlToken from "./YamlToken.js";
/** A `Stream` of typed events over YAML text in document order. */
export * as YamlVisitor from "./YamlVisitor.js";
