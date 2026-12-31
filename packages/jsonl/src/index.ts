/**
 * Append-only, schema-validated JSONL journals as a definable Effect service.
 *
 * The subject is not the format — one JSON value per line needs no library.
 * The subject is the file as a live object: a journal that only ever grows,
 * whose current state is its last valid line, whose tail may be torn mid-append,
 * and which several processes read while one writes.
 *
 * The pure core is synchronous and `Result`-based so a hook script can read the
 * current state of a journal with no Effect runtime at all.
 *
 * @example
 * ```ts
 * import { Envelope, JsonlEvent } from "@effected/jsonl";
 * import { Option, Schema } from "effect";
 *
 * const events = [JsonlEvent.make("state", { data: Schema.Struct({ round: Schema.Number }) })] as const;
 *
 * declare const sourceText: string;
 *
 * // The whole read path for a snapshot journal, with no runtime.
 * const current = Envelope.lastValid(events, sourceText);
 * if (Option.isSome(current)) {
 *   current.value.data.round; // the decoded payload of the last valid envelope
 *   current.value.position.end; // a resumable cursor
 * }
 * ```
 *
 * @see {@link https://effect.website | Effect}
 *
 * @packageDocumentation
 */

/**
 * Decoding, encoding and the envelope-level walk-back, synchronous and `Result`-based.
 *
 * @public
 */
export * as Envelope from "./Envelope.js";
/**
 * The journal service: append, read and follow one JSONL file.
 *
 * @public
 */
export * as Journal from "./Journal.js";
/**
 * The watch seam a journal requires, succeeding only once the watch is armed.
 *
 * @public
 */
export * as JournalWatcher from "./JournalWatcher.js";
/**
 * The errors of the line layer, the envelope layer and the journal.
 *
 * @public
 */
export * as JsonlError from "./JsonlError.js";
/**
 * Event definitions and the registry they form.
 *
 * @public
 */
export * as JsonlEvent from "./JsonlEvent.js";
/**
 * Splitting and parsing JSONL text.
 *
 * @public
 */
export * as Line from "./Line.js";
/**
 * One candidate line, located in the source by UTF-8 byte offset.
 *
 * @public
 */
export * as LineSlice from "./LineSlice.js";
/**
 * The one filter shape every read takes.
 *
 * @public
 */
export * as Slice from "./Slice.js";
