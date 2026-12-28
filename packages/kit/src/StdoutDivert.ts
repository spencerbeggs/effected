import { Buffer } from "node:buffer";
import * as Effect from "effect/Effect";
import type * as LogLevel from "effect/LogLevel";
import type * as Scope from "effect/Scope";

/**
 * Anything with a Node-shaped `write`: a stream (Node's `process.stdout` and
 * `process.stderr`, any `Writable`), a {@link StdoutBuffer}, or a sink of your
 * own.
 *
 * @remarks
 * A sink's `write` receives exactly the arguments the diverted `write` was
 * called with: the chunk, then an optional encoding, then an optional
 * callback. Its return value is ignored: a diverted write always answers
 * `true` (see {@link StdoutDivert}). A sink must call that callback itself, with `null` when the
 * write succeeded, as a `Writable` does: a caller waiting on it (a logger
 * flushing before exit) otherwise never resumes, and Node's `Console` reads
 * any other first argument, `undefined` included, as a write error.
 *
 * @public
 */
export interface StdoutSink {
	// biome-ignore lint/suspicious/noExplicitAny: Node's overloaded `write` signatures only unify through `any` arguments
	write(chunk: any, ...rest: Array<any>): boolean;
}

/**
 * The stream {@link StdoutDivert.install} patches. Node's `process` satisfies
 * it; pass it in from `main`, so nothing here reads `process` itself.
 *
 * @public
 */
export interface StdoutDivertHost {
	readonly stdout: StdoutSink;
}

/**
 * {@link StdoutDivert.install}'s options.
 *
 * @public
 */
export interface StdoutDivertOptions {
	/**
	 * Where every diverted write goes: `process.stderr`, a
	 * {@link StdoutBuffer}, or a sink of your own. Never the host's own
	 * stdout, which `install` refuses.
	 */
	readonly to: StdoutSink;
}

/**
 * {@link StdoutDivert.scoped}'s options.
 *
 * @public
 */
export interface StdoutDivertScopedOptions {
	/** The level the drained text is logged at. Default `"Info"`. */
	readonly logLevel?: LogLevel.Severity;
}

/**
 * One installed diversion: the real writer for the protocol payload, and the
 * way to end the diversion.
 *
 * @public
 */
export interface StdoutDiversion {
	/**
	 * The stream's original `write`, bound to the stream: the one way to reach
	 * the real stdout while a diversion is installed. Every diversion of one
	 * stream hands back the same original, the `write` the stream had before
	 * the first diversion.
	 */
	readonly original: StdoutSink;
	/** Whether this diversion is still installed: `true` until {@link StdoutDiversion.restore} is called. */
	readonly active: boolean;
	/**
	 * Ends this diversion. Idempotent. When it was the last diversion of its
	 * stream, the stream's original `write` is put back.
	 */
	restore(): void;
}

/** One stream's patch: the original `write`, the function standing in for it, and the diversions, newest last. */
interface Patch {
	readonly original: StdoutSink["write"];
	readonly patched: StdoutSink["write"];
	readonly sinks: Array<StdoutSink>;
}

/**
 * One registry per process, shared by every installed copy of this package
 * through a `Symbol.for` key on `globalThis`: two copies diverting one stream
 * share one patch, one stack of sinks and one original.
 */
const registry: WeakMap<StdoutSink, Patch> = ((): WeakMap<StdoutSink, Patch> => {
	const key = Symbol.for("@effected/kit/StdoutDivert");
	const global = globalThis as { [key]?: WeakMap<StdoutSink, Patch> };
	global[key] ??= new WeakMap();
	return global[key];
})();

/** The trailing callback of a `write` call's arguments after the chunk, if any. */
const callbackOf = (args: ArrayLike<unknown>, start: number): ((error: Error | null) => void) | undefined => {
	const last = args.length > start ? args[args.length - 1] : undefined;
	return typeof last === "function" ? (last as (error: Error | null) => void) : undefined;
};

/** Patches `stream` once and returns its patch; a stream already patched keeps its one patch. */
const patchOf = (stream: StdoutSink): Patch => {
	const known = registry.get(stream);
	if (known !== undefined) return known;
	const original = stream.write;
	const sinks: Array<StdoutSink> = [];
	// The index of the sink serving the write in progress, or -1. A write made while a sink is serving
	// (a sink that logs, and the logger writes to stdout) goes to the sink below it, never back into itself
	// and never to the real stream; with no sink below, it is dropped and its callback still called.
	let serving = -1;
	const patched = function divertedWrite(this: unknown): boolean {
		if (serving === -1 && sinks.length === 0) {
			// biome-ignore lint/complexity/noArguments: forwarding `arguments` keeps the hot pass-through path allocation-free
			return original.apply(this, arguments as never);
		}
		const index = (serving === -1 ? sinks.length : serving) - 1;
		const sink = sinks[index];
		if (sink === undefined) {
			// biome-ignore lint/complexity/noArguments: the rare dropped write reads its callback from the same `arguments`
			const callback = callbackOf(arguments, 1);
			if (callback !== undefined) queueMicrotask(() => callback(null));
			return true;
		}
		const previous = serving;
		serving = index;
		try {
			// biome-ignore lint/complexity/noArguments: the sink receives exactly the diverted call's arguments
			sink.write.apply(sink, arguments as never);
		} finally {
			serving = previous;
		}
		// Always true, never the sink's answer: `false` tells the caller to wait for a 'drain' on THIS stream, which is
		// never backed up and never emits one, so `readable.pipe(process.stdout)` would stall for good behind a busy
		// stderr. A stream sink buffers instead; its backpressure is not propagated.
		return true;
	} as StdoutSink["write"];
	const patch: Patch = { original, patched, sinks };
	registry.set(stream, patch);
	stream.write = patched;
	return patch;
};

/**
 * Bytes a diverted stdout was sent, kept in memory: a sink for
 * {@link StdoutDivert.install} that `drain`s to text later, and the sink
 * {@link StdoutDivert.scoped} drains into the logger.
 *
 * @remarks
 * Each chunk is kept as the bytes a real stream would have written: a string
 * chunk is encoded with the write's encoding (`"utf8"` by default, so
 * `write("aGk=", "base64")` keeps `hi`), and a `Uint8Array` or `Buffer` chunk
 * is copied, so a caller reusing its buffer changes nothing kept. The text is
 * decoded once over all the bytes, so a character split across two writes
 * reads whole. A chunk of any other type, or an encoding Node does not know,
 * throws a `TypeError` from `write`, as a real stream's `write` does.
 *
 * Every write's callback is called, on a microtask, with `null`, as a
 * `Writable` calls it: Node's `Console` reads any other first argument,
 * `undefined` included, as a write error.
 *
 * @public
 */
export class StdoutBuffer implements StdoutSink {
	private chunks: Array<Buffer> = [];
	private length = 0;

	/** Keeps the chunk's bytes; see the class remarks. Always returns `true`. */
	// biome-ignore lint/suspicious/noExplicitAny: the Node `write` shape, so the buffer is a sink
	write(chunk: any, ...rest: Array<any>): boolean {
		let bytes: Buffer;
		if (typeof chunk === "string") {
			const encoding = typeof rest[0] === "string" ? rest[0] : "utf8";
			if (!Buffer.isEncoding(encoding)) throw new TypeError(`Unknown encoding: ${encoding}`);
			bytes = Buffer.from(chunk, encoding);
		} else if (chunk instanceof Uint8Array) {
			bytes = Buffer.from(chunk);
		} else {
			throw new TypeError("The chunk must be a string, a Buffer or a Uint8Array.");
		}
		this.chunks.push(bytes);
		this.length += bytes.length;
		const callback = callbackOf(rest, 0);
		if (callback !== undefined) queueMicrotask(() => callback(null));
		return true;
	}

	/** How many bytes are kept. */
	get byteLength(): number {
		return this.length;
	}

	/** Everything kept, decoded as UTF-8. Keeps it. */
	text(): string {
		return Buffer.concat(this.chunks, this.length).toString("utf8");
	}

	/** Everything kept, decoded as UTF-8, and empties the buffer. */
	drain(): string {
		const text = this.text();
		this.chunks = [];
		this.length = 0;
		return text;
	}
}

/** `text` without its trailing line breaks, so a logged line does not end on an empty one. */
const withoutTrailingNewlines = (text: string): string => {
	let end = text.length;
	while (end > 0 && (text.charCodeAt(end - 1) === 10 || text.charCodeAt(end - 1) === 13)) end--;
	return text.slice(0, end);
};

/**
 * Process-wide stdout diversion, for a process whose stdout is a protocol
 * channel: a hook answering with one JSON object, an MCP or LSP server over
 * stdio. Every other write (a `console.log` in a module's top-level code, a
 * timer that fires after the handler returned, a dependency that prints) goes
 * elsewhere, and the payload goes through the original writer.
 *
 * @remarks
 * `install` replaces the host stream's `write`, so every write that reaches
 * `process.stdout.write` is diverted, from any module, any async context, at
 * any time until `restore`. `console.log`, `console.info`, `console.debug`,
 * `console.dir` and `console.table` write through `process.stdout.write` and
 * are diverted with it; `console.error` and `console.warn` write to stderr
 * and are untouched. This is the difference from `StdioCapture` in
 * `@effected/mcp-kit/node`, which diverts only writes made inside one async
 * context and leaves every other context on the real stream.
 *
 * Install it in `main` before importing the rest of the program, so module
 * top-level writes are diverted too:
 *
 * ```ts
 * import { StdoutDivert } from "@effected/kit/node"
 *
 * const { original } = StdoutDivert.install(process, { to: process.stderr })
 * const { run } = await import("./program.js")
 * original.write(`${JSON.stringify(await run())}\n`)
 * ```
 *
 * Installing twice stacks: the stream is patched once, the newest
 * diversion's sink receives the writes, and restoring it (in any order)
 * hands them back to the next newest. Every diversion's `original` is the
 * stream's `write` from before the first one. The patch and the stack live
 * behind a `globalThis` key shared by every installed copy of this package,
 * keyed by the stream, so two copies never stack patches. When the last
 * diversion is restored the original `write` is put back, unless other code
 * replaced `write` in the meantime: then the patch stays and passes every
 * write through, so the later wrapper keeps working.
 *
 * A diverted write always returns `true`, whatever its sink answers. A
 * `false` would tell the caller to wait for a `drain` on stdout, which is not
 * the stream that is backed up and never emits one, so a
 * `readable.pipe(process.stdout)` or a `pipeline(…, process.stdout)` would
 * stall behind a busy stderr. A stream sink buffers what it cannot write yet
 * instead: its backpressure is not propagated. The original writer and a
 * write with nothing installed keep the real stream's return value.
 *
 * Diversions are process-wide, so two concurrent {@link StdoutDivert.scoped}
 * scopes share one stack and the newest catches both scopes' writes. Run
 * work that must not interleave under one `Exclusive` lane.
 *
 * Three kinds of write never pass through `process.stdout.write` and are not
 * diverted: a child process that inherits file descriptor 1, a direct
 * `fs.writeSync(1, …)`, and native code writing to the descriptor.
 *
 * @public
 */
export class StdoutDivert {
	private constructor() {}

	/**
	 * Diverts every write to `host.stdout` to `options.to` until the returned
	 * diversion's `restore` is called. See the class remarks for installing
	 * twice.
	 *
	 * @throws `RangeError` when `options.to` is `host.stdout` itself, which
	 * would divert every write back into itself.
	 */
	static readonly install = (host: StdoutDivertHost, options: StdoutDivertOptions): StdoutDiversion => {
		const stream = host.stdout;
		const sink = options.to;
		if (sink === stream) throw new RangeError("StdoutDivert.install: `to` is the stdout being diverted.");
		const patch = patchOf(stream);
		patch.sinks.push(sink);
		const original: StdoutSink = {
			write: (...args: Array<unknown>): boolean => patch.original.apply(stream, args as [unknown]),
		};
		let active = true;
		return {
			original,
			get active() {
				return active;
			},
			restore: () => {
				if (!active) return;
				active = false;
				const index = patch.sinks.lastIndexOf(sink);
				if (index !== -1) patch.sinks.splice(index, 1);
				if (patch.sinks.length === 0 && stream.write === patch.patched) {
					stream.write = patch.original;
					registry.delete(stream);
				}
			},
		};
	};

	/**
	 * Diverts `host.stdout` into a {@link StdoutBuffer} for the life of the
	 * enclosing `Scope`. When the scope closes, on every exit path, the
	 * diversion is restored and then what it caught is logged once through the
	 * Effect logger, at `logLevel`, annotated `stream: "stdout"`, its trailing
	 * line breaks removed. Nothing caught logs nothing.
	 *
	 * @remarks
	 * The drain logs after the restore, so the log line goes where the
	 * program's logger writes. Core's default logger writes through
	 * `console.log`, which is stdout, unless `References.LogToStderr` is set:
	 * inside a process-wide {@link StdoutDivert.install} that line is diverted
	 * by the outer diversion; without one, set `LogToStderr` or use a logger
	 * that does not write to stdout.
	 */
	static readonly scoped = (
		host: StdoutDivertHost,
		options?: StdoutDivertScopedOptions,
	): Effect.Effect<StdoutDiversion, never, Scope.Scope> =>
		Effect.map(
			Effect.acquireRelease(
				Effect.sync(() => {
					const buffer = new StdoutBuffer();
					return { buffer, diversion: StdoutDivert.install(host, { to: buffer }) };
				}),
				({ buffer, diversion }) =>
					Effect.suspend(() => {
						diversion.restore();
						const text = withoutTrailingNewlines(buffer.drain());
						if (text.length === 0) return Effect.void;
						// span-index-allow: the diversion's own documented log field (stream: "stdout"), not kit telemetry
						return Effect.logWithLevel(options?.logLevel ?? "Info")(text).pipe(Effect.annotateLogs("stream", "stdout"));
					}),
			),
			({ diversion }) => diversion,
		);

	/** A new, empty {@link StdoutBuffer}, to pass as `install`'s `to`. */
	static readonly buffer = (): StdoutBuffer => new StdoutBuffer();
}
