import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as LineSlice from "../LineSlice.js";

/**
 * `Schema.SchemaError` as a schema of itself.
 *
 * A schema issue tree is a live object graph, not something with a wire form,
 * so it is declared by its type guard rather than given an encoding. That is
 * what lets {@link InvalidDataError} be an ordinary schema-backed tagged error while
 * still carrying the failure **structurally** — `error.issue` keeps its paths
 * and expected types — instead of flattening it to a string at the boundary.
 */
const SchemaErrorFromSelf = Schema.declare(Schema.isSchemaError);

/** The ` at byte offset N` suffix, when there is a line to locate. */
const at = (line: LineSlice.LineSlice | undefined): string =>
	line === undefined ? "" : ` at byte offset ${line.offset}`;

/**
 * A line whose `event` tag is not in the registry.
 *
 * Typed rather than a defect on purpose: a journal written by an older or newer
 * version of the same application is hostile input in the technical sense, and
 * a reader that crashed on an unrecognized tag would be unable to skip forward
 * past one. The known tags travel with the error so a caller can report the
 * mismatch without reaching back for the registry.
 *
 * @public
 */
export class UnknownEventError extends Schema.TaggedError<UnknownEventError>()("UnknownEventError", {
	/** The offending line, with its byte offsets into the source. Absent on the encode path. */
	line: Schema.optionalKey(LineSlice.LineSlice),
	/** The unrecognized tag as it appeared on the envelope. */
	event: Schema.String,
	/** The tags this journal's registry does define. */
	known: Schema.Array(Schema.String),
}) {
	override get message(): string {
		return `unknown JSONL event ${JSON.stringify(this.event)}${at(this.line)}`;
	}
}

/**
 * A line whose envelope or payload failed schema validation.
 *
 * Covers both stages of the two-stage decode, distinguished by `event`: the
 * frame itself (`Option.none()` — the line is JSON but not an envelope) and a
 * registered payload (`Option.some(tag)` — the envelope is well-formed but its
 * `data` does not match the schema registered for that tag).
 *
 * The `SchemaError` is carried **whole**, so `error.issue` is the full issue
 * tree with its paths and expected types intact. Nothing here is stringified;
 * `message` renders lazily and only when something asks for it.
 *
 * @public
 */
export class InvalidDataError extends Schema.TaggedError<InvalidDataError>()("InvalidDataError", {
	/**
	 * The offending line, with its byte offsets into the source. Absent when the
	 * failure came from encoding a payload for append, which has no line yet.
	 */
	line: Schema.optionalKey(LineSlice.LineSlice),
	/**
	 * The event tag whose payload schema rejected the data, or `none` when it
	 * was the envelope frame itself that failed.
	 */
	event: Schema.Option(Schema.String),
	/** The schema failure, carried structurally — `issue` is the full tree. */
	error: SchemaErrorFromSelf,
}) {
	override get message(): string {
		const where = Option.isSome(this.event) ? `payload for event ${JSON.stringify(this.event.value)}` : "envelope";
		return `invalid JSONL ${where}${at(this.line)}: ${this.error.message}`;
	}
}

/**
 * An append attempted after a terminal event, by an event not marked `reopen`.
 *
 * A journal whose tail is terminal is quiescent: it is finished, and appending
 * to it would silently resurrect a closed loop. Reopening is legal but must be
 * declared, which is what `reopen` marks.
 *
 * @public
 */
export class TerminalViolationError extends Schema.TaggedError<TerminalViolationError>()("TerminalViolationError", {
	/** The tag of the event whose append was refused. */
	event: Schema.String,
	/** The terminal event currently at the tail of the journal. */
	terminal: Schema.String,
}) {
	override get message(): string {
		return `cannot append ${JSON.stringify(this.event)}: the journal is terminal at ${JSON.stringify(this.terminal)}`;
	}
}

/**
 * An operation against a journal file that does not exist.
 *
 * A missing journal is a **legal state** — building the layer over a path that
 * does not exist yet succeeds, and the watcher activates once the file appears.
 * What is not legal is materializing it implicitly: `append` and `query` fail
 * with this (and `latest` reads as empty) rather than creating the file, so a typo in a path
 * cannot quietly produce a second, empty journal that looks like a working
 * system with no history. Creation is always explicit, via `create`.
 *
 * @public
 */
export class JournalNotFoundError extends Schema.TaggedError<JournalNotFoundError>()("JournalNotFoundError", {
	/** The path that does not exist. */
	path: Schema.String,
}) {
	override get message(): string {
		return `journal not found: ${this.path}`;
	}
}

/**
 * An append refused because the journal's scope has closed.
 *
 * Its own tag rather than a flavour of {@link TerminalViolationError}, because the
 * recoveries have nothing in common: a terminal journal is a *state* the
 * consumer can reason about and reopen from with a `reopen` event, while a
 * closed one is a *lifecycle* fact — this service is gone, and the only moves
 * are to build a new layer or stop.
 *
 * Refusal is deliberately a typed failure rather than a wait. A `Latch` would
 * suspend the late append with no failure channel, turning "the journal is
 * closing" into a hang; failing fast is what lets a caller react.
 *
 * @public
 */
export class JournalClosedError extends Schema.TaggedError<JournalClosedError>()("JournalClosedError", {
	/** The tag of the event whose append was refused. */
	event: Schema.String,
}) {
	override get message(): string {
		return `cannot append ${JSON.stringify(this.event)}: the journal is closed`;
	}
}

/**
 * The journal file was truncated or replaced beneath a reader.
 *
 * The cooperative-writer contract is append-only: a journal only ever grows,
 * and every cursor this package hands out depends on that. When the file shrinks
 * below a tracked offset, or the path comes to name a different file entirely,
 * the contract has been broken by something outside the package and every
 * offset-derived belief is now meaningless.
 *
 * Surfaced rather than repaired, deliberately. Silently re-reading from zero
 * would paper over a real operational fault — a rotating log shipper, a
 * `>` where `>>` was meant — and leave projections quietly inconsistent with
 * the file. The recovery is the consumer's: discard cursor-derived state,
 * re-read, and tell somebody.
 *
 * One tag rather than two, though `reason` distinguishes the causes: truncation
 * and replacement have the **same** recovery, and a tag per cause would split
 * one recovery across two tags.
 *
 * @remarks
 * Detection is as complete as the platform allows and no more. Truncation is
 * caught by size; replacement is caught by inode identity, which
 * `FileSystem.File.Info` exposes as an **`Option`** — on a platform that does
 * not report it, a replacement at equal or greater size is undetectable and
 * only truncation is caught.
 *
 * @public
 */
export class JournalResyncError extends Schema.TaggedError<JournalResyncError>()("JournalResyncError", {
	/** The journal path whose file changed identity or shrank. */
	path: Schema.String,
	/** Which contract breach was detected. Diagnostic; the recovery is the same. */
	reason: Schema.Literals(["truncated", "replaced"]),
	/** The logical offset the reader had consumed to. */
	expected: Schema.Number,
	/** The file's logical size when the breach was noticed. */
	actual: Schema.Number,
}) {
	override get message(): string {
		return `journal ${this.reason} beneath the reader at ${this.path}: consumed ${this.expected}, file is now ${this.actual}`;
	}
}
