import type { Cause } from "effect";
import { Context, Effect, Fiber, Layer, References, Runtime, Stdio, Stream } from "effect";
import { McpSchema } from "effect/ai";

/**
 * The line-length cap core's stdio NDJSON decoder applies, with the same
 * predicate (`length > cap`). The guard counts bytes, never fewer than a
 * line's UTF-16 code units, so no line core would reject as too long reaches
 * core whichever of the two core counts.
 *
 * @internal
 */
export const MAX_FRAME_LENGTH = 16 * 1024 * 1024;

/**
 * The JSON-RPC 2.0 answer to a frame that is not JSON, newline-framed. The id
 * is `null` because no id can be read from an unparseable frame.
 *
 * @internal
 */
export const PARSE_ERROR_FRAME = `${JSON.stringify({
	jsonrpc: "2.0",
	id: null,
	error: { code: McpSchema.PARSE_ERROR_CODE, message: "Parse error" },
})}\n`;

/**
 * The JSON-RPC 2.0 answer to a frame that is JSON but no JSON-RPC message
 * core can handle, newline-framed. The id is `null` because such a frame
 * carries no usable id.
 *
 * @internal
 */
export const INVALID_REQUEST_FRAME = `${JSON.stringify({
	jsonrpc: "2.0",
	id: null,
	error: { code: McpSchema.INVALID_REQUEST_ERROR_CODE, message: "Invalid Request" },
})}\n`;

/**
 * One stdin chunk after the guard: the bytes to hand to core, and the reply
 * frames the guard answered lines with instead, in stdin order.
 *
 * @internal
 */
export interface FrameGuardStep {
	readonly forward: Uint8Array | undefined;
	readonly replies: ReadonlyArray<string>;
}

const NEWLINE = 0x0a;

const BYTE_ORDER_MARK = String.fromCodePoint(0xfeff);

/** JSON's insignificant whitespace, minus the newline that ends the line. */
const BLANK = /^[ \t\r]*$/;

const isNullish = (value: unknown): boolean => value === null || value === undefined;

/**
 * The guard's answer to one non-blank line within the cap, or `undefined` to
 * forward it to core.
 *
 * @remarks
 * A frame that parses is forwarded unless core would skip it without a
 * reply, where JSON-RPC 2.0 requires an Invalid Request:
 *
 * - a value that is neither an object nor an array;
 * - an object with a `method` that is not a string and no usable `id` (with
 *   an `id`, core answers `-32601` itself);
 * - an object with neither `method` nor `id`: every JSON-RPC request carries a
 *   `method` and every response an `id`, so it is neither, and core ignores it
 *   as a response to nothing.
 *
 * A frame whose `method` starts with `@effect/rpc/` is an ordinary request or
 * notification to core, which serves MCP with Effect's RPC control messages
 * turned off: a notification is ignored and a request answered `-32601`.
 *
 * Arrays are forwarded: core answers a batch `-32600` itself. So is any object
 * with an `id` and no `method`, which is a response; JSON-RPC never answers a
 * response.
 */
const answerFor = (line: string): string | undefined => {
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch {
		return PARSE_ERROR_FRAME;
	}
	if (typeof value !== "object" || value === null) return INVALID_REQUEST_FRAME;
	if (Array.isArray(value)) return undefined;
	const message = value as { readonly method?: unknown; readonly id?: unknown };
	if (Object.hasOwn(message, "method")) {
		return typeof message.method !== "string" && isNullish(message.id) ? INVALID_REQUEST_FRAME : undefined;
	}
	return Object.hasOwn(message, "id") ? undefined : INVALID_REQUEST_FRAME;
};

/**
 * A stateful step over stdin chunks that forwards only complete lines core's
 * decoder will parse and answer, each with its newline.
 *
 * @remarks
 * JSON-RPC 2.0 requires a reply to every line that is not a request,
 * notification or response, and core does not give one to each: an object
 * whose `method` is not a string and that has no `id` gets none, and what core
 * answers to a line past its cap differs across the versions this package
 * accepts. The guard answers all of them itself, with
 * {@link PARSE_ERROR_FRAME} or {@link INVALID_REQUEST_FRAME} for the caller
 * to write.
 *
 * - Lines are split as bytes and decoded one by one, so a character split
 *   across chunks decodes whole, and a line that is not UTF-8 is answered
 *   `-32700` without touching the lines around it.
 * - A byte-order mark is stripped only at the start of the stream. A U+FEFF
 *   opening any later line stays in that line, where `JSON.parse` rejects it.
 * - A partial line is held until its newline arrives.
 * - A line of JSON whitespace only is not a frame: dropped, not answered.
 * - A line that is JSON is answered `-32600` when it is not an object or an
 *   array, when its `method` is not a string and it has no usable `id`, or
 *   when it has neither `method` nor `id`.
 * - Everything else goes to core.
 * - A line longer than `maxFrameLength` bytes is answered once, as soon
 *   as the held part exceeds the cap, and the rest of it is discarded up to
 *   its newline. Nothing is held beyond the cap.
 *
 * Create one guard per stdin: its state must outlive core re-subscribing to
 * stdin after any failure in its read loop, or a held partial line is lost.
 *
 * @internal
 */
export const makeFrameGuard = (maxFrameLength: number = MAX_FRAME_LENGTH): ((chunk: Uint8Array) => FrameGuardStep) => {
	// Keeps U+FEFF: only the one that opens the stream is a byte-order mark.
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	const encoder = new TextEncoder();
	// The held part of the current line, and its size in bytes.
	let pending: Array<Uint8Array> = [];
	let size = 0;
	let atStart = true;
	// Discarding the rest of an over-cap line, already answered, up to its newline.
	let discarding = false;

	/** The current line, ended by `last`, as text; `undefined` when it is not UTF-8. */
	const takeLine = (last: Uint8Array): string | undefined => {
		let line = last;
		if (pending.length > 0) {
			line = new Uint8Array(size);
			let offset = 0;
			for (const part of [...pending, last]) {
				line.set(part, offset);
				offset += part.length;
			}
		}
		try {
			return decoder.decode(line);
		} catch {
			return undefined;
		}
	};

	return (chunk) => {
		let forward = "";
		const replies: Array<string> = [];
		let start = 0;
		while (start < chunk.length) {
			// No multibyte UTF-8 character holds a newline byte.
			const newline = chunk.indexOf(NEWLINE, start);
			const complete = newline !== -1;
			const part = chunk.subarray(start, complete ? newline : chunk.length);
			start = complete ? newline + 1 : chunk.length;
			if (discarding) {
				discarding = !complete;
				continue;
			}
			size += part.length;
			if (size > maxFrameLength) {
				replies.push(PARSE_ERROR_FRAME);
				discarding = !complete;
			} else if (complete) {
				const text = takeLine(part);
				const line = atStart && text?.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
				if (line === undefined) replies.push(PARSE_ERROR_FRAME);
				else if (!BLANK.test(line)) {
					const answer = answerFor(line);
					if (answer === undefined) forward += `${line}\n`;
					else replies.push(answer);
				}
			} else {
				// A copy, since the chunk may be a view over memory its reader reuses. `slice` on a `Buffer` is another view.
				pending.push(new Uint8Array(part));
				continue;
			}
			pending = [];
			size = 0;
			atStart = false;
		}
		return { forward: forward === "" ? undefined : encoder.encode(forward), replies };
	};
};

/**
 * `Stdio` whose `stdin` carries only lines core's decoder will parse and
 * answer, writing the guard's reply to every other line on `stdout`: one
 * write per chunk, replies in stdin order. Everything else is the ambient
 * `Stdio`.
 *
 * @remarks
 * One guard per call, shared by every subscription to the returned `stdin`,
 * because core re-subscribes after a failure and builds its own decoder once.
 *
 * A reply that cannot be written goes to `endSession`, which must not return:
 * as a failure of `stdin`, core would retry it and keep serving a session whose
 * stdout is gone.
 *
 * @internal
 */
export const guardStdin = (
	stdio: Stdio.Stdio,
	endSession: (cause: Cause.Cause<unknown>) => Effect.Effect<never>,
): Stdio.Stdio => {
	const step = makeFrameGuard();
	return Stdio.make({
		args: stdio.args,
		stdinIsTerminal: stdio.stdinIsTerminal,
		stdoutIsTerminal: stdio.stdoutIsTerminal,
		stdout: (options) => stdio.stdout(options),
		stderr: (options) => stdio.stderr(options),
		stdin: stdio.stdin.pipe(
			Stream.mapEffect((chunk) => {
				const { forward, replies } = step(chunk);
				return replies.length === 0
					? Effect.succeed(forward)
					: Stream.run(Stream.make(replies.join("")), stdio.stdout()).pipe(
							Effect.catchCause(endSession),
							Effect.as(forward),
						);
			}),
			Stream.filter((chunk): chunk is Uint8Array => chunk !== undefined),
		),
	});
};

/**
 * A layer replacing the ambient `Stdio` with {@link guardStdin}'s, for one
 * server layer only.
 *
 * @remarks
 * A function, never a module constant: layers memoize by reference, so one
 * shared constant is built once per graph, and a second server in that graph
 * would read the first server's guarded stdin. Each call mints a fresh layer;
 * `McpStdio.layer` calls it once per server.
 *
 * When a reply of the guard cannot be written, it ends the session as core
 * does when a reply of its own cannot: the cause on stderr, then an interrupt
 * of the fiber that builds the server, with exit code 1. The interrupt is
 * detached, because it waits for the scope that holds the guard to close.
 *
 * @internal
 */
export const makeGuardedStdio = (): Layer.Layer<Stdio.Stdio, never, Stdio.Stdio> =>
	Layer.effect(
		Stdio.Stdio,
		Effect.withFiber((fiber) =>
			Effect.map(Stdio.Stdio, (stdio) =>
				guardStdin(stdio, (cause) =>
					Effect.logError(cause).pipe(
						Effect.provideService(References.LogToStderr, true),
						Effect.ensuring(Fiber.interruptAs(fiber, undefined, Context.make(Runtime.InterruptExitCode, 1))),
						Effect.forkDetach({ startImmediately: true }),
						Effect.andThen(Effect.never),
					),
				),
			),
		),
	);
