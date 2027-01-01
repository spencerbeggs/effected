import * as Schema from "effect/Schema";

/** Characters of captured output `messageWithOutput` renders, from the tail. */
const MAX_OUTPUT_TAIL_CHARS = 2000;

/** The last {@link MAX_OUTPUT_TAIL_CHARS} characters of `text`, trimmed, with a marker when the head was cut. */
const tail = (text: string): string => {
	const trimmed = text.trim();
	if (trimmed.length <= MAX_OUTPUT_TAIL_CHARS) return trimmed;
	return `...[${trimmed.length - MAX_OUTPUT_TAIL_CHARS} chars truncated from head]...\n${trimmed.slice(-MAX_OUTPUT_TAIL_CHARS)}`;
};

/**
 * Why {@link LspProbe.initialize} could not prove a Language Server boots, or why an {@link LspProcess.LspProcess} read failed.
 *
 * @remarks
 * - `StreamEnded`: the server's stdout ended before the response the probe was waiting for, usually because it exited;
 *   a stream that ended inside a frame lands here too. The probe's message carries the exit code; the server's stderr
 *   is on `stderr`.
 * - `InvalidFrame`: stdout carried bytes that are not an LSP frame, most often a log line written to stdout, which is
 *   the protocol wire. The message names the frame rule and the byte offset; the offending bytes are on `stdout`.
 * - `NotJsonRpc`: a well-framed body that is not a JSON-RPC 2.0 message; the body is on `stdout`.
 * - `TimedOut`: the exchange outlived `LspProbe.Options.timeout`. The message names the step the probe was waiting on;
 *   the stderr so far is on `stderr`. A server that ignores `exit` and waits for stdin to close fails here.
 *
 * `message` never carries what the server wrote. A span may record the failure, and a tracer may export its message,
 * so the server's output stays on `stderr` and `stdout`, which a caller reads on purpose.
 * {@link LspTestError.LspTestError.messageWithOutput} renders the message with the output's tail for a caller that wants it in
 * its own report, a test's failure message included.
 *
 * A JSON-RPC error answering `initialize` or `shutdown` is not a failure: it is returned in the result for the caller
 * to assert on.
 *
 * @public
 */
export class LspTestError extends Schema.TaggedError<LspTestError>()("LspTestError", {
	/** Which failure occurred; see the list above. */
	reason: Schema.Literals(["StreamEnded", "InvalidFrame", "NotJsonRpc", "TimedOut"]),
	/** A human-readable description of what went wrong, without anything the server wrote. */
	message: Schema.String,
	/**
	 * What the server wrote to stderr, for a `StreamEnded` or `TimedOut` failure: all of it when the probe waited for
	 * the server to exit, the text so far otherwise. Absent when the server wrote nothing.
	 */
	stderr: Schema.optionalKey(Schema.String),
	/**
	 * The stdout bytes the failure is about: the start of the offending frame for an `InvalidFrame` failure or a
	 * `StreamEnded` one that ended inside a frame (JSON-quoted), the body for `NotJsonRpc`.
	 */
	stdout: Schema.optionalKey(Schema.String),
}) {
	/**
	 * The message followed by `:` and the last 2000 characters of the output, or the message alone when there is none.
	 *
	 * @remarks
	 * Reads `stderr`, or `stdout` when stderr is blank. For a caller's own report: a span never sees it.
	 */
	messageWithOutput(): string {
		const stream = this.stderr?.trim() ? this.stderr : this.stdout?.trim() ? this.stdout : undefined;
		return stream === undefined ? this.message : `${this.message}:\n${tail(stream)}`;
	}
}
