import { assert, describe, it } from "@effect/vitest";
import { Cause, Console, Deferred, Effect, Exit, Layer, Logger, Result, Stdio, Stream } from "effect";
import { McpProtocol } from "effect/ai";
import { McpStdio } from "../src/index.js";
import { McpHarness } from "../src/testing.js";
import { fixtureServer, fixtureServerMerged } from "./fixtures/server.js";

interface ToolResult {
	readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
	readonly structuredContent?: unknown;
	readonly isError?: boolean;
}
const resultOf = (response: { readonly result?: unknown }): ToolResult => response.result as ToolResult;

const PROTOCOLS = [McpProtocol.v2026_07_28, McpProtocol.v2025_11_25, McpProtocol.v2025_06_18] as const;

describe("McpHarness wire matrix", () => {
	for (const protocol of PROTOCOLS) {
		describe(protocol.protocolVersion, () => {
			it.effect("a success carries structuredContent and the same object as JSON text", () =>
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(fixtureServer(), { protocol });
					yield* harness.initialize;
					const result = resultOf(yield* harness.callTool("echo", { text: "hi" }));
					assert.deepStrictEqual(result.structuredContent, { text: "hi" });
					assert.strictEqual(result.content[0]?.text, JSON.stringify({ text: "hi" }));
					assert.notStrictEqual(result.isError, true);
				}),
			);

			it.effect("a declared failure is isError text with the remediation folded in, and no structuredContent", () =>
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(fixtureServer(), { protocol });
					yield* harness.initialize;
					const result = resultOf(yield* harness.callTool("lookup", { id: "nope" }));
					assert.isTrue(result.isError);
					assert.strictEqual(result.content[0]?.text, 'No thing "nope". Check the id. Try list_things.');
					assert.isUndefined(result.structuredContent);
				}),
			);

			it.effect("invalid params: JSON-RPC -32602 on 2025-06-18, an isError result on the later revisions", () =>
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(fixtureServer(), { protocol });
					yield* harness.initialize;
					const response = yield* harness.callTool("echo", { text: 42 });
					if (protocol.protocolVersion === "2025-06-18") {
						assert.strictEqual((response.error as { readonly code: number }).code, -32602);
						assert.isUndefined(response.result);
					} else {
						assert.isUndefined(response.error);
						assert.isTrue(resultOf(response).isError);
					}
				}),
			);
		});
	}
});

describe("McpHarness", () => {
	it.effect("a zero-parameter tool round-trips an empty arguments object", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			assert.deepStrictEqual(resultOf(yield* harness.callTool("ping")).structuredContent, { pong: true });
		}),
	);

	it.effect("a handler defect is scrubbed on the wire and logged on stderr, never through console.log", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const result = resultOf(yield* harness.callTool("boom"));
			assert.strictEqual(result.content[0]?.text, "Tool execution failed due to an internal server error.");
			assert.include(yield* harness.stderrSoFar, "kaboom");
			assert.deepStrictEqual(yield* harness.consoleLogSoFar, []);
		}),
	);

	it.effect("the same holds when the toolkit is merged beside McpStdio.layer instead of provided with it", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServerMerged());
			yield* harness.initialize;
			yield* harness.callTool("boom");
			assert.include(yield* harness.stderrSoFar, "kaboom");
			assert.deepStrictEqual(yield* harness.consoleLogSoFar, []);
		}),
	);

	it.live("closing stdin mid-request drains: the in-flight call still answers", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const pending = yield* harness.startRequest("tools/call", { name: "slow", arguments: {} });
			yield* harness.close;
			const response = yield* pending.response.pipe(Effect.timeout("2 seconds"));
			assert.deepStrictEqual(resultOf(response).structuredContent, { ok: true });
		}),
	);

	it.live("stop mid-request fails the pending call with ServerStopped instead of hanging", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const pending = yield* harness.startRequest("tools/call", { name: "hang", arguments: {} });
			yield* harness.stop;
			const failure = yield* Effect.flip(pending.response).pipe(Effect.timeout("2 seconds"));
			assert.strictEqual(failure._tag, "McpTestFailure");
			assert.strictEqual(failure._tag === "McpTestFailure" ? failure.reason : undefined, "ServerStopped");
		}),
	);

	it.live("awaitOutboundMethod after close fails with ServerStopped instead of hanging", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			yield* harness.close;
			const failure = yield* Effect.flip(harness.awaitOutboundMethod("never/sent")).pipe(Effect.timeout("2 seconds"));
			assert.strictEqual(failure._tag, "McpTestFailure");
			assert.strictEqual(failure._tag === "McpTestFailure" ? failure.reason : undefined, "ServerStopped");
		}),
	);

	it.effect("resources: listResources then readResource round trips the fixture resource", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const resources = yield* harness.listResources;
			assert.deepStrictEqual(
				resources.map((resource) => resource.uri),
				["fixture://thing"],
			);
			assert.strictEqual(resources[0]?.name, "thing");
			assert.strictEqual(resources[0]?.mimeType, "text/plain");
			const response = yield* harness.readResource("fixture://thing");
			const result = response.result as { readonly contents: ReadonlyArray<{ readonly text?: string }> };
			assert.strictEqual(result.contents[0]?.text, "fixture content");
		}),
	);

	it.effect("resources: reading an unknown uri surfaces whatever core returns", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const response = yield* harness.readResource("fixture://missing");
			assert.isUndefined(response.result);
			const error = response.error as { readonly code: number; readonly message: string };
			assert.strictEqual(error.code, -32002);
			assert.include(error.message, "fixture://missing");
		}),
	);

	it.effect("responses are matched by id: a later request resolves while an earlier one is still pending", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const hung = yield* harness.startRequest("tools/call", { name: "hang", arguments: {} });
			const echoed = yield* harness.startRequest("tools/call", { name: "echo", arguments: { text: "second" } });
			assert.isBelow(hung.id, echoed.id);
			const response = yield* echoed.response;
			assert.strictEqual(response.id, echoed.id);
			assert.deepStrictEqual(resultOf(response).structuredContent, { text: "second" });
		}),
	);

	it.effect("positive control: a layer merged beside McpStdio.layer logs its build through console.log", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(
				Layer.mergeAll(
					Layer.effectDiscard(Effect.logError("build-log")),
					McpStdio.layer({ name: "merged-log", version: "0.0.0" }),
				),
			);
			assert.isTrue((yield* harness.consoleLogSoFar).some((line) => line.includes("build-log")));
			assert.notInclude(yield* harness.stderrSoFar, "build-log");
		}),
	);

	it.effect("a captured console argument keeps what the console shows, and a null-prototype one never throws", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(
				Layer.mergeAll(
					Layer.effectDiscard(Console.log("args:", Object.create(null), { a: 1 }, new Error("boom"), 7)),
					McpStdio.layer({ name: "described-log", version: "0.0.0" }),
				),
			);
			// `Error: boom`, the error's own string form, not the bare message; `{}` for the null-prototype object,
			// whose `String()` throws.
			assert.deepStrictEqual(yield* harness.consoleLogSoFar, ['args: {} {"a":1} Error: boom 7']);
		}),
	);

	it.effect("an object carrying a message is recorded whole, and a value with no rendering falls back", () =>
		Effect.gen(function* () {
			const cyclic: Record<string, unknown> = Object.create(null);
			cyclic.self = cyclic;
			const harness = yield* McpHarness.make(
				Layer.mergeAll(
					Layer.effectDiscard(
						Console.log({ message: "x", code: 1 }, [1, "two"], new TypeError("bad"), new Date(0).getTime(), cyclic),
					),
					McpStdio.layer({ name: "whole-log", version: "0.0.0" }),
				),
			);
			// No string form and no JSON (a cycle with no prototype): the describer's own last resort.
			assert.deepStrictEqual(yield* harness.consoleLogSoFar, [
				'{"message":"x","code":1} [1,"two"] TypeError: bad 0 [unprintable value]',
			]);
		}),
	);

	it.effect("a layer composed with provideMerge(McpStdio.layer) logs its build on stderr, never console.log", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(
				Layer.effectDiscard(Effect.logError("build-log")).pipe(
					Layer.provideMerge(McpStdio.layer({ name: "provided-log", version: "0.0.0" })),
				),
			);
			assert.include(yield* harness.stderrSoFar, "build-log");
			assert.deepStrictEqual(yield* harness.consoleLogSoFar, []);
		}),
	);

	it.effect("Logger.consoleJson ignores LogToStderr: under McpStdio.layer it still writes through console.log", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(
				Layer.effectDiscard(Effect.logError("json-log")).pipe(
					Layer.provide(Logger.layer([Logger.consoleJson])),
					Layer.provideMerge(McpStdio.layer({ name: "json-log", version: "0.0.0" })),
				),
			);
			// console.log is stdout in a real process: the wire.
			assert.isTrue((yield* harness.consoleLogSoFar).some((line) => line.includes("json-log")));
			assert.notInclude(yield* harness.stderrSoFar, "json-log");
		}),
	);

	it.effect("control: the same JSON format wrapped in Logger.withConsoleError logs on stderr", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(
				Layer.effectDiscard(Effect.logError("json-log")).pipe(
					Layer.provide(Logger.layer([Logger.withConsoleError(Logger.formatJson)])),
					Layer.provideMerge(McpStdio.layer({ name: "json-err", version: "0.0.0" })),
				),
			);
			assert.include(yield* harness.stderrSoFar, "json-log");
			assert.deepStrictEqual(yield* harness.consoleLogSoFar, []);
		}),
	);

	it.effect("stateless: a caller-supplied _meta protocolVersion wins over the harness's own", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2026_07_28 });
			yield* harness.initialize;
			const response = yield* harness.request("tools/list", {
				_meta: { "io.modelcontextprotocol/protocolVersion": "1999-01-01" },
			});
			// The caller's revision reached the server: core refuses it by name instead of serving the harness's own.
			const error = response.error as {
				readonly code: number;
				readonly message: string;
				readonly data: { readonly requested: string };
			};
			assert.strictEqual(error.code, -32022);
			assert.include(error.message, "1999-01-01");
			assert.strictEqual(error.data.requested, "1999-01-01");
			assert.isUndefined(response.result);
		}),
	);

	it.effect("initializeWith: a harness made for 2025-11-25 negotiates 2025-06-18 and is served that revision", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			const response = yield* harness.initializeWith("2025-06-18");
			assert.strictEqual((response.result as { readonly protocolVersion: string }).protocolVersion, "2025-06-18");
			// Invalid params answer as JSON-RPC -32602 only on 2025-06-18: the session really speaks it.
			const invalid = yield* harness.callTool("echo", { text: 42 });
			assert.strictEqual((invalid.error as { readonly code: number }).code, -32602);
		}),
	);

	it.effect("initializeWith the harness's own revision behaves as initialize (positive control)", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2025_06_18 });
			const viaWith = yield* harness.initializeWith("2025-06-18");
			assert.strictEqual((viaWith.result as { readonly protocolVersion: string }).protocolVersion, "2025-06-18");
			assert.deepStrictEqual(resultOf(yield* harness.callTool("echo", { text: "ok" })).structuredContent, {
				text: "ok",
			});
		}),
	);

	it.effect("initializeWith an unknown revision returns the server's counter-offer as data", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2025_06_18 });
			const response = yield* harness.initializeWith("1999-01-01");
			// The server answers with its own latest stateful revision, not the harness's configured one.
			assert.strictEqual((response.result as { readonly protocolVersion: string }).protocolVersion, "2025-11-25");
		}),
	);

	it.effect("initializeWith sends notifications/initialized after an accepted initialize", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initializeWith("2025-06-18");
			const methods = (yield* harness.sentSoFar).map((frame) => (frame as { readonly method?: string }).method);
			assert.deepStrictEqual(methods, ["initialize", "notifications/initialized"]);
		}),
	);

	it.effect("initializeWith the stateless revision is counter-offered the latest stateful one", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			const response = yield* harness.initializeWith("2026-07-28");
			assert.strictEqual((response.result as { readonly protocolVersion: string }).protocolVersion, "2025-11-25");
		}),
	);

	it.effect("initializeWith on a stateless harness: -32601, and no notifications/initialized after it", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2026_07_28 });
			const response = yield* harness.initializeWith("2025-11-25");
			assert.strictEqual((response.error as { readonly code: number }).code, -32601);
			assert.isUndefined(response.result);
			const methods = (yield* harness.sentSoFar).map((frame) => (frame as { readonly method?: string }).method);
			assert.deepStrictEqual(methods, ["initialize"]);
		}),
	);

	describe("a server that refuses initialize", () => {
		/**
		 * `fixtures/fake-server.mjs --fail-initialize`, in process: every `initialize` is answered with a -32602 error,
		 * any other request with `{}`, and a notification is not answered.
		 */
		const refusingServer = Layer.effectDiscard(
			Effect.gen(function* () {
				const stdio = yield* Stdio.Stdio;
				yield* stdio.stdin.pipe(
					Stream.decodeText(),
					Stream.splitLines,
					Stream.map((line) => JSON.parse(line) as { readonly id?: unknown; readonly method?: string }),
					Stream.filter((message) => message.id !== undefined),
					Stream.map(
						(message) =>
							`${JSON.stringify(
								message.method === "initialize"
									? { jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "unsupported protocol version" } }
									: { jsonrpc: "2.0", id: message.id, result: {} },
							)}\n`,
					),
					Stream.run(stdio.stdout()),
					Effect.forkScoped,
				);
			}),
		);
		const methods = (harness: McpHarness) =>
			Effect.map(harness.sentSoFar, (sent) => sent.map((frame) => (frame as { readonly method?: string }).method));

		it.effect("initialize returns the refusal and sends no notifications/initialized after it", () =>
			Effect.gen(function* () {
				const harness = yield* McpHarness.make(refusingServer);
				const response = yield* harness.initialize;
				assert.strictEqual((response.error as { readonly code: number }).code, -32602);
				// A round trip after the refusal: a notification sent behind the response would be recorded by now.
				yield* harness.request("ping");
				assert.deepStrictEqual(yield* methods(harness), ["initialize", "ping"]);
			}),
		);

		it.effect("initializeWith returns the refusal and sends no notifications/initialized after it", () =>
			Effect.gen(function* () {
				const harness = yield* McpHarness.make(refusingServer);
				const response = yield* harness.initializeWith("2025-06-18");
				assert.strictEqual((response.error as { readonly code: number }).code, -32602);
				yield* harness.request("ping");
				assert.deepStrictEqual(yield* methods(harness), ["initialize", "ping"]);
			}),
		);
	});

	it.effect("sentSoFar records sendRaw values and requests in order", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.sendRaw({ jsonrpc: "2.0", method: "notifications/whatever" });
			yield* harness.initialize;
			const methods = (yield* harness.sentSoFar).map((frame) => (frame as { readonly method?: string }).method);
			assert.deepStrictEqual(methods, ["notifications/whatever", "initialize", "notifications/initialized"]);
		}),
	);

	it.effect("sentSoFar records the frame as written, not the caller's object", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			const message: { jsonrpc: string; method: string; params: { tag: string } } = {
				jsonrpc: "2.0",
				method: "notifications/whatever",
				params: { tag: "before" },
			};
			yield* harness.sendRaw(message);
			message.method = "notifications/mutated";
			message.params.tag = "after";
			const [recorded] = yield* harness.sentSoFar;
			assert.deepStrictEqual(recorded, { jsonrpc: "2.0", method: "notifications/whatever", params: { tag: "before" } });
			assert.notStrictEqual(recorded, message);
		}),
	);

	it.effect("stateful: a request before initialize fails fast with NotInitialized, naming the revision", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2025_06_18 });
			const failure = yield* Effect.flip(harness.callTool("echo", { text: "early" }));
			assert.strictEqual(failure.reason, "NotInitialized");
			assert.include(failure.message, "call initialize first on stateful protocol 2025-06-18");
			// Not the server's opaque refusal: the request never reached it.
			assert.notInclude(failure.message, "Invalid request metadata");
			yield* harness.initialize;
			assert.deepStrictEqual(resultOf(yield* harness.callTool("echo", { text: "late" })).structuredContent, {
				text: "late",
			});
		}),
	);

	it.effect("stateful: ping is written before initialize and the server answers it {}", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			const response = yield* harness.request("ping");
			assert.deepStrictEqual(response.result, {});
			// Control: every other request is still gated, and ping sent nothing else.
			assert.strictEqual((yield* Effect.flip(harness.request("tools/list"))).reason, "NotInitialized");
			assert.deepStrictEqual(
				(yield* harness.sentSoFar).map((frame) => (frame as { readonly method?: unknown }).method),
				["ping"],
			);
		}),
	);

	it.effect("stateless: a request needs no initialize first (positive control)", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2026_07_28 });
			assert.deepStrictEqual(resultOf(yield* harness.callTool("echo", { text: "early" })).structuredContent, {
				text: "early",
			});
		}),
	);

	it.effect("stateful: an initialize written with sendRaw is ungated and lifts the precondition", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.sendRaw({
				jsonrpc: "2.0",
				id: 50,
				method: "initialize",
				params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "raw", version: "0.0.0" } },
			});
			yield* harness.sendRaw({ jsonrpc: "2.0", method: "notifications/initialized" });
			assert.deepStrictEqual(resultOf(yield* harness.callTool("echo", { text: "raw" })).structuredContent, {
				text: "raw",
			});
		}),
	);

	it.effect("strictStdout: a stray non-JSON-RPC stdout line is a defect", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			const exit = yield* Effect.exit(harness.callTool("garble"));
			assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
			const defect = Exit.isFailure(exit) ? Result.getOrUndefined(Cause.findDefect(exit.cause)) : undefined;
			assert.include(String(defect), "not JSON-RPC");
		}),
	);

	it.effect("strictStdout false: the stray line is skipped and the call completes (positive control)", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { strictStdout: false });
			yield* harness.initialize;
			assert.deepStrictEqual(resultOf(yield* harness.callTool("garble")).structuredContent, { ok: true });
		}),
	);

	describe("a stdout line past the 16 Mi frame cap", () => {
		const MIB = "x".repeat(1 << 20);
		/** The fixture server, plus seventeen MiB written to its stdout as it starts, then a break. */
		const flooding = Layer.mergeAll(
			fixtureServer(),
			Layer.effectDiscard(
				Effect.flatMap(Stdio.Stdio, (stdio) =>
					Stream.run(Stream.make(...Array.from({ length: 17 }, () => MIB), "\n"), stdio.stdout()),
				).pipe(Effect.orDie),
			),
		);

		it.effect("strictStdout: dies the waits, naming the cap", () =>
			Effect.gen(function* () {
				const harness = yield* McpHarness.make(flooding);
				const exit = yield* Effect.exit(harness.initialize);
				assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
				const defect = Exit.isFailure(exit) ? Result.getOrUndefined(Cause.findDefect(exit.cause)) : undefined;
				assert.include(String(defect), "longer than 16777216 UTF-16 code units");
			}),
		);

		it.effect("strictStdout false: the line is dropped and the frames after it still route (positive control)", () =>
			Effect.gen(function* () {
				const harness = yield* McpHarness.make(flooding, { strictStdout: false });
				yield* harness.initialize;
				assert.deepStrictEqual(resultOf(yield* harness.callTool("echo", { text: "after" })).structuredContent, {
					text: "after",
				});
			}),
		);
	});

	it.effect("a server layer that fails to build fails make with that error instead of hanging", () =>
		Effect.gen(function* () {
			const broken = Layer.mergeAll(
				McpStdio.layer({ name: "broken", version: "0.0.0" }),
				Layer.effectDiscard(Effect.fail(new Error("no config"))),
			);
			const failure = yield* Effect.flip(McpHarness.make(broken));
			assert.strictEqual(failure.message, "no config");
		}),
	);

	it.live("awaitOutboundMethod returns a server notification that interleaves with responses", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			yield* harness.callTool("grow");
			const notification = yield* harness
				.awaitOutboundMethod("notifications/tools/list_changed")
				.pipe(Effect.timeout("2 seconds"));
			assert.strictEqual(notification.method, "notifications/tools/list_changed");
		}),
	);
});

describe("McpHarness received frames", () => {
	const TOOLS_CHANGED = "notifications/tools/list_changed";

	it.effect("receivedSoFar lists a server notification without consuming it, and never a response", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			assert.strictEqual(yield* harness.receivedCount(TOOLS_CHANGED), 0);
			yield* harness.callTool("grow");
			yield* harness.settle;
			const received = yield* harness.receivedSoFar;
			assert.deepStrictEqual(
				received.map((message) => message.method),
				[TOOLS_CHANGED],
			);
			// Reading it took nothing from the wait, and the wait takes nothing from it.
			const awaited = yield* harness.awaitOutboundMethod(TOOLS_CHANGED);
			assert.deepStrictEqual(awaited, received[0]);
			assert.strictEqual(yield* harness.receivedCount(TOOLS_CHANGED), 1);
			assert.strictEqual((yield* harness.receivedSoFar).length, 1);
		}),
	);

	it.effect("receivedCount is cumulative and counts one method only", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			yield* harness.callTool("grow");
			assert.strictEqual(yield* harness.receivedCount(TOOLS_CHANGED), 1);
			yield* harness.callTool("grow");
			assert.strictEqual(yield* harness.receivedCount(TOOLS_CHANGED), 2);
			assert.strictEqual(yield* harness.receivedCount("notifications/resources/list_changed"), 0);
		}),
	);

	it.effect("receivedSoFar is a snapshot the caller cannot write through", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.initialize;
			yield* harness.callTool("grow");
			yield* harness.settle;
			((yield* harness.receivedSoFar) as Array<unknown>).length = 0;
			assert.strictEqual((yield* harness.receivedSoFar).length, 1);
		}),
	);

	it.effect("settle works before initialize, sends pings, and fails once the server has stopped", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer());
			yield* harness.settle;
			const pings = (yield* harness.sentSoFar).filter((frame) => (frame as { method?: string }).method === "ping");
			assert.strictEqual(pings.length, 2);
			yield* harness.stop;
			const failure = yield* Effect.flip(harness.settle);
			assert.strictEqual(failure.reason, "ServerStopped");
		}),
	);

	for (const protocol of PROTOCOLS) {
		it.effect(`${protocol.protocolVersion}: settle returns`, () =>
			Effect.gen(function* () {
				const harness = yield* McpHarness.make(fixtureServer(), { protocol });
				yield* harness.initialize;
				yield* harness.settle;
				assert.strictEqual(yield* harness.receivedCount("never/sent"), 0);
			}),
		);
	}
});

describe("McpHarness beside an ambient stdio server", () => {
	it.live("a harness made inside an Effect.provide of another McpStdio server still serves its own", () =>
		Effect.gen(function* () {
			const outcome = yield* Deferred.make<unknown, unknown>();
			// Core's stdio protocol interrupts the fiber that built it once its scope closes, so nothing
			// after a completed Effect.provide of a stdio server runs: report through a Deferred instead.
			yield* Effect.forkChild(
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(fixtureServer());
					yield* harness.initialize;
					yield* Deferred.succeed(
						outcome,
						resultOf(yield* harness.callTool("echo", { text: "own" })).structuredContent,
					);
				}).pipe(
					Effect.catchCause((cause) => Deferred.failCause(outcome, cause)),
					Effect.provide(
						McpStdio.layer({ name: "ambient", version: "0.0.0" }).pipe(
							Layer.provide(Stdio.layerTest({ stdin: Stream.never })),
						),
					),
				),
			);
			assert.deepStrictEqual(yield* Deferred.await(outcome), { text: "own" });
		}).pipe(Effect.timeout("3 seconds")),
	);
});
