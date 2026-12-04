import { Buffer } from "node:buffer";
import { Console as NodeConsole } from "node:console";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Logger, References } from "effect";
import type { StdoutSink } from "../src/node.js";
import { StdoutBuffer, StdoutDivert } from "../src/node.js";

/**
 * A stdout double: records every write as text and calls a trailing callback, as a stream does. `listenerCount`,
 * `once` and `removeListener` are the listener methods Node's `Console` calls around a write; without them it
 * swallows the TypeError and writes nothing.
 */
const makeStream = () => {
	const writes: Array<string> = [];
	const stream = {
		listenerCount: () => 0,
		once: () => stream,
		removeListener: () => stream,
		// biome-ignore lint/suspicious/noExplicitAny: the Node `write` shape
		write(chunk: any, ...rest: Array<any>): boolean {
			writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
			const last = rest.at(-1);
			if (typeof last === "function") queueMicrotask(() => last(null));
			return true;
		},
	};
	return { host: { stdout: stream as StdoutSink }, stream: stream as StdoutSink, writes };
};

/** A sink double that records text. */
const makeSink = () => {
	const seen: Array<string> = [];
	const sink: StdoutSink = {
		write: (chunk: unknown) => {
			seen.push(String(chunk));
			return true;
		},
	};
	return { sink, seen };
};

/** A logger that records each message (joined) with its level and its annotations. */
const recordLogs = () => {
	const logs: Array<{ level: string; text: string; annotations: Record<string, unknown> }> = [];
	const layer = Logger.layer([
		Logger.make<unknown, void>(({ message, logLevel, fiber }) => {
			logs.push({
				level: logLevel,
				text: (Array.isArray(message) ? message : [message]).map(String).join(" "),
				annotations: { ...fiber.getRef(References.CurrentLogAnnotations) },
			});
		}),
	]);
	return { logs, layer };
};

describe("StdoutDivert.install", () => {
	it.effect("diverts every write to the sink, and the original still reaches the real stream", () =>
		Effect.sync(() => {
			const { host, writes } = makeStream();
			const { sink, seen } = makeSink();
			const diversion = StdoutDivert.install(host, { to: sink });
			host.stdout.write("stray\n");
			diversion.original.write('{"ok":true}\n');
			assert.deepStrictEqual(seen, ["stray\n"]);
			assert.deepStrictEqual(writes, ['{"ok":true}\n']);
		}),
	);

	it.effect("restore puts the stream's own write back, and is idempotent", () =>
		Effect.sync(() => {
			const { host, stream, writes } = makeStream();
			const own = stream.write;
			const { sink, seen } = makeSink();
			const diversion = StdoutDivert.install(host, { to: sink });
			assert.notStrictEqual(stream.write, own);
			assert.isTrue(diversion.active);
			diversion.restore();
			diversion.restore();
			assert.isFalse(diversion.active);
			assert.strictEqual(stream.write, own);
			host.stdout.write("after\n");
			assert.deepStrictEqual(writes, ["after\n"]);
			assert.deepStrictEqual(seen, []);
		}),
	);

	it.effect("console.log on a console over the stream is diverted, because it looks write up on every call", () =>
		Effect.sync(() => {
			const { host, writes } = makeStream();
			const errors = makeStream();
			const console = new NodeConsole({ stdout: host.stdout as never, stderr: errors.stream as never });
			console.log("before");
			const { sink, seen } = makeSink();
			StdoutDivert.install(host, { to: sink });
			console.log("top-level");
			console.info("info");
			console.error("to stderr");
			assert.deepStrictEqual(writes, ["before\n"]);
			assert.deepStrictEqual(seen, ["top-level\n", "info\n"]);
			assert.deepStrictEqual(errors.writes, ["to stderr\n"]);
		}),
	);

	it.effect("a real Console over the stream writes into a StdoutBuffer sink without its error handler firing", () =>
		Effect.gen(function* () {
			const { host } = makeStream();
			const errors = makeStream();
			const console = new NodeConsole({ stdout: host.stdout as never, stderr: errors.stream as never });
			const buffer = StdoutDivert.buffer();
			const diversion = StdoutDivert.install(host, { to: buffer });
			console.log("into the buffer");
			// Console's write callback runs on a microtask; with any first argument but null it reads the stream's
			// _writableState, which a structural stream does not have, and throws as an unhandled error.
			yield* Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 1)));
			diversion.restore();
			assert.strictEqual(buffer.text(), "into the buffer\n");
		}),
	);

	it.effect("a timer that fires later, in another async context, is still diverted", () =>
		Effect.gen(function* () {
			const { host, writes } = makeStream();
			const { sink, seen } = makeSink();
			StdoutDivert.install(host, { to: sink });
			yield* Effect.promise(
				() =>
					new Promise<void>((resolve) =>
						setTimeout(() => {
							host.stdout.write("late\n");
							resolve();
						}, 1),
					),
			);
			assert.deepStrictEqual(seen, ["late\n"]);
			assert.deepStrictEqual(writes, []);
		}),
	);

	it.effect("the sink receives the write's exact arguments, and the stream's callback runs", () =>
		Effect.gen(function* () {
			const { host } = makeStream();
			const calls: Array<ReadonlyArray<unknown>> = [];
			const sink: StdoutSink = {
				write: (...args: Array<unknown>) => {
					calls.push(args);
					const last = args.at(-1);
					if (typeof last === "function") last();
					return false;
				},
			};
			StdoutDivert.install(host, { to: sink });
			const done = yield* Effect.promise(
				() => new Promise<boolean>((resolve) => host.stdout.write("aGk=", "base64", () => resolve(true))),
			);
			assert.isTrue(done);
			assert.strictEqual(calls.length, 1);
			assert.strictEqual(calls[0]?.[0], "aGk=");
			assert.strictEqual(calls[0]?.[1], "base64");
			assert.strictEqual(
				host.stdout.write("x"),
				true,
				"a diverted write answers true whatever the sink answers: stdout itself is never backed up",
			);
		}),
	);

	it.effect("refuses to divert a stream into itself", () =>
		Effect.sync(() => {
			const { host, stream } = makeStream();
			const own = stream.write;
			assert.throws(() => StdoutDivert.install(host, { to: stream }), RangeError);
			assert.strictEqual(stream.write, own, "nothing was patched");
		}),
	);
});

describe("StdoutDivert.install under a backed-up sink", () => {
	/** A real stdout stand-in that is never backed up, and a sink whose one-byte buffer is always full. */
	const makeStreams = () => {
		const reached: Array<string> = [];
		const stdout = new Writable({
			write: (chunk: Buffer, _encoding, callback) => {
				reached.push(chunk.toString());
				callback();
			},
		});
		const caught: Array<string> = [];
		const sink = new Writable({
			highWaterMark: 1,
			write: (chunk: Buffer, _encoding, callback) => {
				caught.push(chunk.toString());
				setTimeout(callback, 1);
			},
		});
		return { stdout, sink, reached, caught };
	};

	it.live(
		"a pipeline into the diverted stdout completes while the sink applies backpressure",
		() =>
			Effect.gen(function* () {
				const { stdout, sink, reached, caught } = makeStreams();
				assert.isFalse(sink.write("probe"), "control: the sink does answer false");
				caught.length = 0;
				const diversion = StdoutDivert.install({ stdout }, { to: sink });
				const chunks = Array.from({ length: 20 }, (_, index) => `chunk ${index}\n`);
				// The pipeline never ends stdout's own stream: a hook keeps writing its answer after it.
				yield* Effect.promise(() => pipeline(Readable.from(chunks), stdout, { end: false })).pipe(
					Effect.timeoutOrElse({
						duration: "5 seconds",
						orElse: () => Effect.die(new Error("the pipeline stalled waiting for a drain on stdout")),
					}),
				);
				diversion.restore();
				yield* Effect.promise(() => new Promise<void>((resolve) => sink.end(resolve)));
				assert.deepStrictEqual(caught, chunks, "every chunk reached the sink, in order");
				assert.deepStrictEqual(reached, [], "and none reached stdout");
			}),
		{ timeout: 30_000 },
	);

	it.effect("the original writer and the pass-through keep the real stream's return value", () =>
		Effect.sync(() => {
			const stream: StdoutSink = { write: () => false };
			const { sink } = makeSink();
			const diversion = StdoutDivert.install({ stdout: stream }, { to: sink });
			assert.strictEqual(diversion.original.write("payload"), false, "the original keeps its backpressure signal");
			const second = StdoutDivert.install({ stdout: stream }, { to: sink });
			diversion.restore();
			second.restore();
			assert.strictEqual(stream.write("after"), false);
		}),
	);

	it.effect(
		"with a foreign wrapper keeping the patch installed, a write with no sink passes the real value through",
		() =>
			Effect.sync(() => {
				const stream: StdoutSink = { write: () => false };
				const { sink } = makeSink();
				const diversion = StdoutDivert.install({ stdout: stream }, { to: sink });
				const ours = stream.write;
				stream.write = (...args: Array<unknown>) => ours.apply(stream, args as [unknown]);
				diversion.restore();
				assert.strictEqual(stream.write("x"), false);
			}),
	);
});

describe("StdoutDivert.install, twice", () => {
	it.effect("stacks on one patch: the newest sink catches, and restoring it hands writes back", () =>
		Effect.sync(() => {
			const { host, stream, writes } = makeStream();
			const own = stream.write;
			const first = makeSink();
			const second = makeSink();
			const outer = StdoutDivert.install(host, { to: first.sink });
			const patched = stream.write;
			const inner = StdoutDivert.install(host, { to: second.sink });
			assert.strictEqual(stream.write, patched, "the second install adds no second patch");
			host.stdout.write("a");
			inner.restore();
			host.stdout.write("b");
			outer.restore();
			host.stdout.write("c");
			assert.deepStrictEqual(second.seen, ["a"]);
			assert.deepStrictEqual(first.seen, ["b"]);
			assert.deepStrictEqual(writes, ["c"]);
			assert.strictEqual(stream.write, own);
		}),
	);

	it.effect("restoring out of order removes only that diversion, and every original is the real writer", () =>
		Effect.sync(() => {
			const { host, stream, writes } = makeStream();
			const own = stream.write;
			const first = makeSink();
			const second = makeSink();
			const outer = StdoutDivert.install(host, { to: first.sink });
			const inner = StdoutDivert.install(host, { to: second.sink });
			outer.restore();
			host.stdout.write("a");
			inner.original.write("payload");
			outer.original.write("payload too");
			inner.restore();
			assert.deepStrictEqual(second.seen, ["a"]);
			assert.deepStrictEqual(first.seen, []);
			assert.deepStrictEqual(writes, ["payload", "payload too"]);
			assert.strictEqual(stream.write, own);
		}),
	);

	it.effect("two host objects over one stream share its one patch", () =>
		Effect.sync(() => {
			const { stream, writes } = makeStream();
			const own = stream.write;
			const first = makeSink();
			const second = makeSink();
			const a = StdoutDivert.install({ stdout: stream }, { to: first.sink });
			const patched = stream.write;
			const b = StdoutDivert.install({ stdout: stream }, { to: second.sink });
			assert.strictEqual(stream.write, patched);
			b.original.write("real");
			b.restore();
			a.restore();
			assert.deepStrictEqual(writes, ["real"]);
			assert.strictEqual(stream.write, own);
		}),
	);

	it.effect("the same sink installed twice needs both restores", () =>
		Effect.sync(() => {
			const { host, writes } = makeStream();
			const { sink, seen } = makeSink();
			const a = StdoutDivert.install(host, { to: sink });
			const b = StdoutDivert.install(host, { to: sink });
			a.restore();
			host.stdout.write("still diverted");
			b.restore();
			host.stdout.write("real");
			assert.deepStrictEqual(seen, ["still diverted"]);
			assert.deepStrictEqual(writes, ["real"]);
		}),
	);

	it.effect("a sink that writes to stdout reaches the sink below it, or nothing, never the real stream", () =>
		Effect.gen(function* () {
			const { host, writes } = makeStream();
			const lower = makeSink();
			const echoed: Array<string> = [];
			const echo: StdoutSink = {
				write: (chunk: unknown) => {
					echoed.push(String(chunk));
					return host.stdout.write(`echo:${String(chunk)}`, () => echoed.push("callback"));
				},
			};
			const outer = StdoutDivert.install(host, { to: lower.sink });
			const inner = StdoutDivert.install(host, { to: echo });
			host.stdout.write("a");
			assert.deepStrictEqual(lower.seen, ["echo:a"]);
			outer.restore();
			host.stdout.write("b");
			yield* Effect.promise(() => Promise.resolve());
			assert.deepStrictEqual(echoed, ["a", "b", "callback"], "a dropped write still has its callback called");
			assert.deepStrictEqual(writes, []);
			inner.restore();
		}),
	);

	it.effect("when other code wrapped write after the install, the last restore leaves the wrapper working", () =>
		Effect.sync(() => {
			const { host, stream, writes } = makeStream();
			const { sink, seen } = makeSink();
			const diversion = StdoutDivert.install(host, { to: sink });
			const ours = stream.write;
			const wrapped: Array<string> = [];
			stream.write = (chunk: unknown, ...rest: Array<unknown>) => {
				wrapped.push(String(chunk));
				return ours.call(stream, chunk, ...rest);
			};
			const wrapper = stream.write;
			host.stdout.write("a");
			diversion.restore();
			assert.strictEqual(stream.write, wrapper, "the later wrapper is not clobbered");
			host.stdout.write("b");
			assert.deepStrictEqual(wrapped, ["a", "b"]);
			assert.deepStrictEqual(seen, ["a"]);
			assert.deepStrictEqual(writes, ["b"], "with nothing installed the patch passes through");
		}),
	);
});

describe("StdoutBuffer", () => {
	it.effect("keeps a string chunk as the bytes its encoding names", () =>
		Effect.sync(() => {
			const buffer = StdoutDivert.buffer();
			buffer.write("aGk=", "base64");
			buffer.write("2021", "hex");
			buffer.write("é");
			buffer.write("é", "latin1");
			assert.strictEqual(buffer.byteLength, 2 + 2 + 2 + 1);
			assert.strictEqual(buffer.text(), `hi !é�`);
		}),
	);

	it.effect("copies a Buffer or Uint8Array chunk, and decodes a character split across writes whole", () =>
		Effect.sync(() => {
			const buffer = new StdoutBuffer();
			const bytes = Buffer.from("€", "utf8");
			buffer.write(bytes.subarray(0, 1));
			buffer.write(new Uint8Array(bytes.subarray(1)));
			bytes.fill(0);
			assert.strictEqual(buffer.text(), "€");
		}),
	);

	it.effect("drain returns the text and empties the buffer; text keeps it", () =>
		Effect.sync(() => {
			const buffer = new StdoutBuffer();
			buffer.write("one\n");
			assert.strictEqual(buffer.text(), "one\n");
			assert.strictEqual(buffer.drain(), "one\n");
			assert.strictEqual(buffer.byteLength, 0);
			assert.strictEqual(buffer.drain(), "");
		}),
	);

	it.effect("calls the write's callback, after either the chunk or the encoding", () =>
		Effect.gen(function* () {
			const buffer = new StdoutBuffer();
			const order: Array<ReadonlyArray<unknown>> = [];
			buffer.write("a", (...args: Array<unknown>) => order.push(["a", ...args]));
			buffer.write("Yg==", "base64", (...args: Array<unknown>) => order.push(["b", ...args]));
			assert.deepStrictEqual(order, [], "callbacks are asynchronous, as a stream's are");
			yield* Effect.promise(() => Promise.resolve());
			assert.deepStrictEqual(
				order,
				[
					["a", null],
					["b", null],
				],
				"called with null, as a Writable calls it",
			);
			assert.strictEqual(buffer.text(), "ab");
		}),
	);

	it.effect("refuses an unknown encoding and a chunk that is not text or bytes, as a stream does", () =>
		Effect.sync(() => {
			const buffer = new StdoutBuffer();
			assert.throws(() => buffer.write("x", "klingon"), TypeError);
			assert.throws(() => buffer.write(42), TypeError);
			assert.throws(() => buffer.write({ length: 1 }), TypeError);
			assert.strictEqual(buffer.byteLength, 0);
		}),
	);
});

describe("StdoutDivert.scoped", () => {
	it.effect("diverts inside the scope, then restores and logs what it caught once, annotated", () =>
		Effect.gen(function* () {
			const { host, stream, writes } = makeStream();
			const own = stream.write;
			const { logs, layer } = recordLogs();
			yield* Effect.scoped(
				Effect.gen(function* () {
					const diversion = yield* StdoutDivert.scoped(host, { logLevel: "Warn" });
					host.stdout.write("one\n");
					host.stdout.write("two\n");
					diversion.original.write("payload\n");
					assert.deepStrictEqual(logs, [], "nothing is logged while the scope is open");
				}),
			).pipe(Effect.provide(layer));
			assert.strictEqual(stream.write, own);
			assert.deepStrictEqual(writes, ["payload\n"]);
			assert.deepStrictEqual(logs, [
				{ level: "Warn", text: "one\ntwo", annotations: { "effected.kit.stream": "stdout" } },
			]);
		}),
	);

	it.effect("logs at Info by default, and logs nothing when nothing was caught", () =>
		Effect.gen(function* () {
			const { host } = makeStream();
			const { logs, layer } = recordLogs();
			yield* Effect.scoped(StdoutDivert.scoped(host)).pipe(Effect.provide(layer));
			assert.deepStrictEqual(logs, []);
			yield* Effect.scoped(
				Effect.andThen(
					StdoutDivert.scoped(host),
					Effect.sync(() => host.stdout.write("x")),
				),
			).pipe(Effect.provide(layer));
			assert.deepStrictEqual(
				logs.map((log) => [log.level, log.text]),
				[["Info", "x"]],
			);
		}),
	);

	it.effect("restores and drains on failure and on interruption", () =>
		Effect.gen(function* () {
			const { host, stream } = makeStream();
			const own = stream.write;
			const { logs, layer } = recordLogs();
			const failed = yield* Effect.flip(
				Effect.scoped(
					Effect.andThen(
						StdoutDivert.scoped(host),
						Effect.andThen(
							Effect.sync(() => host.stdout.write("before failure")),
							Effect.fail("boom"),
						),
					),
				).pipe(Effect.provide(layer)),
			);
			assert.strictEqual(failed, "boom");
			assert.strictEqual(stream.write, own);
			yield* Effect.exit(
				Effect.scoped(
					Effect.andThen(
						StdoutDivert.scoped(host),
						Effect.andThen(
							Effect.sync(() => host.stdout.write("before interrupt")),
							Effect.interrupt,
						),
					),
				).pipe(Effect.provide(layer)),
			);
			assert.strictEqual(stream.write, own);
			assert.deepStrictEqual(
				logs.map((log) => log.text),
				["before failure", "before interrupt"],
			);
		}),
	);

	it.effect("inside a process-wide install, the drained log line written to stdout goes to the outer sink", () =>
		Effect.gen(function* () {
			const { host, writes } = makeStream();
			const outer = makeSink();
			const diversion = StdoutDivert.install(host, { to: outer.sink });
			const toStdout = Logger.layer([
				Logger.make<unknown, void>(({ message }) => {
					host.stdout.write(`log: ${(Array.isArray(message) ? message : [message]).map(String).join(" ")}\n`);
				}),
			]);
			yield* Effect.scoped(
				Effect.andThen(
					StdoutDivert.scoped(host),
					Effect.sync(() => host.stdout.write("caught\n")),
				),
			).pipe(Effect.provide(toStdout));
			diversion.restore();
			assert.deepStrictEqual(outer.seen, ["log: caught\n"]);
			assert.deepStrictEqual(writes, []);
		}),
	);
});
