import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, PlatformError, Schedule, Sink, Stream } from "effect";
import { McpProtocol } from "effect/ai";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { McpProcess } from "../src/testing.js";

const FAKE = join(import.meta.dirname, "fixtures", "fake-server.mjs");
const command = (...flags: ReadonlyArray<string>) =>
	ChildProcess.make(process.execPath, [FAKE, ...flags], { env: { PATH: process.env.PATH ?? "" } });
const INITIALIZE = {
	jsonrpc: "2.0",
	id: 1,
	method: "initialize",
	params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } },
};

describe("McpProcess", () => {
	it.live("readUntilResponse reads past an interleaved notification and returns what it saw", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			yield* server.send(INITIALIZE);
			const { response, seen } = yield* server.readUntilResponse(1);
			assert.strictEqual(response.id, 1);
			assert.deepStrictEqual(
				seen.map((message) => message.method ?? `response:${String(message.id)}`),
				["notifications/tools/list_changed", "response:1"],
			);
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a child that exits before responding fails the read instead of hanging", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--exit-early"));
			yield* server.send(INITIALIZE);
			const failure = yield* Effect.flip(server.readUntilResponse(1));
			assert.strictEqual(failure.reason, "StreamEnded");
			assert.strictEqual(yield* server.exitCode, 3);
			assert.strictEqual(yield* server.stderrFinal, "fatal: config missing\n");
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("closeStdin ends the child with exit 0, after which nextLine fails", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			yield* server.handshake();
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
			assert.strictEqual((yield* Effect.flip(server.nextLine)).reason, "StreamEnded");
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("closeStdin delivers every frame offered before it (Queue.end, never Queue.shutdown)", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--count-on-end"));
			yield* server.send({ jsonrpc: "2.0", method: "a" });
			yield* server.send({ jsonrpc: "2.0", method: "b" });
			yield* server.send({ jsonrpc: "2.0", method: "c" });
			yield* server.closeStdin;
			const count = JSON.parse(yield* server.nextLine) as { readonly params: { readonly frames: number } };
			assert.strictEqual(count.params.frames, 3);
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("sendRaw writes its text as given, so one frame can arrive in two writes", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--count-on-end"));
			yield* server.sendRaw('{"jsonrpc":"2.0","met');
			yield* server.sendRaw('hod":"a"}\n');
			yield* server.closeStdin;
			const count = JSON.parse(yield* server.nextLine) as {
				readonly params: { readonly frames: number; readonly methods: ReadonlyArray<string> };
			};
			assert.deepStrictEqual(count.params, { frames: 1, methods: ["a"] });
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a stdout line that is not JSON-RPC fails readUntilResponse with NotJsonRpc", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--noise"));
			yield* server.send(INITIALIZE);
			assert.strictEqual((yield* Effect.flip(server.readUntilResponse(1))).reason, "NotJsonRpc");
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);
	it.live("handshake sends notifications/initialized after the initialize response", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--count-on-end"));
			const response = yield* server.handshake();
			assert.strictEqual(response.id, 1);
			yield* server.closeStdin;
			const count = JSON.parse(yield* server.nextLine) as {
				readonly params: { readonly methods: ReadonlyArray<string> };
			};
			assert.deepStrictEqual(count.params.methods, ["initialize", "notifications/initialized"]);
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("handshake sends no notifications/initialized after a refused initialize", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--fail-initialize", "--count-on-end"));
			const response = yield* server.handshake();
			assert.isDefined(response.error, "control: the server refused initialize");
			yield* server.closeStdin;
			const count = JSON.parse(yield* server.nextLine) as {
				readonly params: { readonly methods: ReadonlyArray<string> };
			};
			assert.deepStrictEqual(count.params.methods, ["initialize"]);
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("handshake speaks server/discover on a stateless revision and sends nothing after it", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--count-on-end"));
			const response = yield* server.handshake(McpProtocol.v2026_07_28);
			assert.deepStrictEqual((response.result as { supportedVersions: ReadonlyArray<string> }).supportedVersions, [
				"2026-07-28",
			]);
			yield* server.closeStdin;
			const count = JSON.parse(yield* server.nextLine) as {
				readonly params: { readonly methods: ReadonlyArray<string> };
			};
			assert.deepStrictEqual(count.params.methods, ["server/discover"]);
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("stderrSoFar reads stderr while the child is still running", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--stderr-on-start"));
			const sofar = yield* Effect.repeat(server.stderrSoFar, {
				schedule: Schedule.spaced("10 millis"),
				until: (text) => text.length > 0,
			});
			assert.strictEqual(sofar, "booting\n");
			assert.strictEqual((yield* server.handshake()).id, 1);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
			assert.strictEqual(yield* server.stderrFinal, "booting\n");
		}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a stdin pump failure is named in the StreamEnded message", () =>
		Effect.gen(function* () {
			// A spawner double: real Node writes to a dead child's stdin do not
			// fail deterministically, so the pump failure is injected here.
			const epipe = PlatformError.systemError({
				_tag: "Unknown",
				module: "ChildProcess",
				method: "stdin",
				description: "EPIPE",
			});
			const spawner = ChildProcessSpawner.make(() =>
				Effect.succeed(
					ChildProcessSpawner.makeHandle({
						pid: ChildProcessSpawner.ProcessId(1),
						exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
						exitStatus: Effect.map(Effect.succeed(ChildProcessSpawner.ExitCode(1)), (code) => ({
							_tag: "Exited" as const,
							code,
						})),
						isRunning: Effect.succeed(false),
						kill: () => Effect.void,
						stdin: Sink.fail(epipe),
						// stdout ends only after the pump has already failed.
						stdout: Stream.fromEffect(Effect.sleep("100 millis")).pipe(Stream.drain),
						stderr: Stream.empty,
						all: Stream.empty,
						getInputFd: () => Sink.drain,
						getOutputFd: () => Stream.empty,
						unref: Effect.succeed(Effect.void),
					}),
				),
			);
			const server = yield* McpProcess.spawn(command()).pipe(
				Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
			);
			yield* server.send({ jsonrpc: "2.0", method: "a" });
			const failure = yield* Effect.flip(server.nextLine);
			assert.strictEqual(failure.reason, "StreamEnded");
			assert.include(failure.message, "stdin pump failed");
			assert.include(failure.message, "EPIPE");
		}).pipe(Effect.timeout("3 seconds")),
	);

	describe("stderrUntil", () => {
		it.live("waits across chunks written on later ticks and returns the text that matched", () =>
			Effect.gen(function* () {
				const server = yield* McpProcess.spawn(command("--stderr-later"));
				// Control: nothing is there yet, so a single read would have missed it.
				assert.strictEqual(yield* server.stderrSoFar, "");
				const text = yield* server.stderrUntil((sofar) => sofar.includes("part-two"), { timeout: "2 seconds" });
				assert.strictEqual(text, "report: part-one part-two\n");
				yield* server.closeStdin;
				assert.strictEqual(yield* server.exitCode, 0);
			}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
		);

		it.live("returns the text already there when the predicate holds at once", () =>
			Effect.gen(function* () {
				const server = yield* McpProcess.spawn(command("--stderr-on-start"));
				const text = yield* server.stderrUntil((sofar) => sofar.includes("booting"), { timeout: "2 seconds" });
				// Called again once matched, it answers from the current text without waiting for a new chunk.
				assert.strictEqual(yield* server.stderrUntil((sofar) => sofar === text, { timeout: "100 millis" }), text);
				yield* server.closeStdin;
				assert.strictEqual(yield* server.exitCode, 0);
			}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
		);

		it.live("fails TimedOut, carrying the stderr so far, when the predicate never holds", () =>
			Effect.gen(function* () {
				const server = yield* McpProcess.spawn(command("--stderr-on-start"));
				const failure = yield* Effect.flip(
					server.stderrUntil((sofar) => sofar.includes("never written"), { timeout: "300 millis" }),
				);
				assert.strictEqual(failure.reason, "TimedOut");
				assert.include(failure.message, "within 300ms");
				assert.include(failure.message, "booting");
				yield* server.closeStdin;
			}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
		);

		it.live("fails StreamEnded as soon as the child exits without a match, not at the timeout", () =>
			Effect.gen(function* () {
				const server = yield* McpProcess.spawn(command("--exit-early"));
				yield* server.send(INITIALIZE);
				const failure = yield* Effect.flip(
					server.stderrUntil((sofar) => sofar.includes("never written"), { timeout: "30 seconds" }),
				);
				assert.strictEqual(failure.reason, "StreamEnded");
				assert.include(failure.message, "fatal: config missing");
			}).pipe(Effect.timeout("3 seconds"), Effect.provide(NodeServices.layer)),
		);
	});
});

describe("McpProcess over-long stdout lines", () => {
	const MIB = "x".repeat(1 << 20);

	/** A scripted child whose stdout is `chunks` and then never ends, so nothing can wait for its end. */
	const childWriting = (chunks: ReadonlyArray<string>) => {
		const encoder = new TextEncoder();
		return Layer.succeed(
			ChildProcessSpawner.ChildProcessSpawner,
			ChildProcessSpawner.make(() =>
				Effect.succeed(
					ChildProcessSpawner.makeHandle({
						pid: ChildProcessSpawner.ProcessId(1),
						exitCode: Effect.never,
						exitStatus: Effect.never,
						isRunning: Effect.succeed(true),
						kill: () => Effect.void,
						stdin: Sink.drain,
						stdout: Stream.concat(Stream.fromIterable(chunks.map((chunk) => encoder.encode(chunk))), Stream.never),
						stderr: Stream.never,
						all: Stream.never,
						getInputFd: () => Sink.drain,
						getOutputFd: () => Stream.never,
						unref: Effect.succeed(Effect.void),
					}),
				),
			),
		);
	};

	it.effect(
		"a line past the 16 Mi frame cap fails nextLine NotJsonRpc before the line ends, and the next line reads",
		() =>
			Effect.gen(function* () {
				// Seventeen MiB with no break yet, then a break and a frame.
				const chunks = [...Array.from({ length: 17 }, () => MIB), '\n{"jsonrpc":"2.0","method":"after"}\n'];
				const server = yield* McpProcess.spawn(command()).pipe(Effect.provide(childWriting(chunks)));
				const failure = yield* Effect.flip(server.nextLine);
				assert.strictEqual(failure.reason, "NotJsonRpc");
				assert.include(failure.message, "longer than 16777216 UTF-16 code units");
				assert.strictEqual(yield* server.nextLine, '{"jsonrpc":"2.0","method":"after"}');
			}),
	);

	it.effect("the overflow is reported while the child is still writing the line", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command()).pipe(
				Effect.provide(childWriting(Array.from({ length: 17 }, () => MIB))),
			);
			assert.strictEqual((yield* Effect.flip(server.nextLine)).reason, "NotJsonRpc");
		}),
	);

	it.effect("readUntilResponse fails on it the same way", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command()).pipe(
				Effect.provide(childWriting([...Array.from({ length: 17 }, () => MIB), "\n"])),
			);
			assert.strictEqual((yield* Effect.flip(server.readUntilResponse(1))).reason, "NotJsonRpc");
		}),
	);
});

describe("McpProcess transcript, kill and pid", () => {
	it.live("transcript holds every stdout line, read and unread, and every stderr byte, once both end", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--stderr-on-start", "--count-on-end"));
			yield* server.handshake();
			const sofar = yield* server.stdoutSoFar;
			assert.include(sofar, '"method":"notifications/tools/list_changed"', "a line read past is kept");
			assert.include(sofar, '"id":1', "the line the handshake took is kept");
			yield* server.closeStdin;
			const transcript = yield* server.transcript;
			const lines = transcript.stdout.split("\n").filter((line) => line !== "");
			assert.deepStrictEqual(
				lines.map((line) => (JSON.parse(line) as { readonly method?: string }).method ?? "response"),
				["notifications/tools/list_changed", "response", "count"],
				"the unread count line is there too",
			);
			assert.strictEqual(transcript.stderr, "booting\n");
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("the transcript keeps a stdout line that is not JSON-RPC, for a stdout-stays-the-wire check", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--noise"));
			yield* server.closeStdin;
			const { stdout } = yield* server.transcript;
			assert.strictEqual(stdout, "this line is not json-rpc\n");
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("kill sends SIGTERM by default and waits for the exit the signal caused", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			yield* server.handshake();
			yield* server.kill();
			// The fake server exits 0 on its own; a process the signal ended has no exit code to read.
			const exit = yield* Effect.exit(server.exitCode);
			assert.isTrue(exit._tag === "Failure");
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("pid is the child's own: a signal sent to it from the test ends the server", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			assert.isAbove(server.pid, 0);
			yield* server.handshake();
			process.kill(server.pid, "SIGKILL");
			const exit = yield* Effect.exit(server.exitCode);
			assert.isTrue(exit._tag === "Failure");
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);
});

describe("McpProcess.connected", () => {
	it.live("handshake turns connected true only once the initialize response is read", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			assert.isFalse(yield* server.connected);
			const response = yield* server.handshake();
			assert.strictEqual(response.id, 1);
			assert.isTrue(yield* server.connected);
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("an initialize sent by hand marks it connected too, once any reader reads its response", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			yield* server.send({ ...INITIALIZE, id: "init" });
			assert.isFalse(yield* server.connected, "nothing has read the response yet");
			// The fake server writes a notification first: the first line read leaves it unconnected.
			yield* server.nextLine;
			assert.isFalse(yield* server.connected, "a notification is not the answer");
			yield* server.nextLine;
			assert.isTrue(yield* server.connected);
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a refused initialize leaves it unconnected", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command("--fail-initialize"));
			const response = yield* server.handshake();
			assert.isDefined(response.error);
			assert.isFalse(yield* server.connected);
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a successful response to another request never marks it connected", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			// The fake server answers `server/discover` with a result: a success that is not `initialize`'s.
			yield* server.send({ jsonrpc: "2.0", id: 2, method: "server/discover", params: {} });
			const { response } = yield* server.readUntilResponse(2);
			assert.isUndefined(response.error, "control: the response is a success");
			assert.isFalse(yield* server.connected);
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a stateless server/discover handshake leaves it unconnected", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(command());
			yield* server.handshake(McpProtocol.v2026_07_28);
			assert.isFalse(yield* server.connected);
		}).pipe(Effect.scoped, Effect.timeout("5 seconds"), Effect.provide(NodeServices.layer)),
	);
});
