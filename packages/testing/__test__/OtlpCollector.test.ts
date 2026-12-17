import { join } from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Context, Effect, Fiber, Layer, Ref } from "effect";
import { FetchHttpClient, HttpBody, HttpClient, HttpServer } from "effect/http";
import { NetAddress } from "effect/net";
import { Otlp } from "effect/observability";
import type { OtlpCollectorServer, OtlpExportedSpan } from "../src/index.js";
import { OtlpCollector, SourceProcess, assertSame } from "../src/index.js";

class Marker extends Context.Service<Marker, string>()("test/Marker") {}

const CHILD = join(import.meta.dirname, "fixtures", "otlp-child.mts");

/**
 * A real server on 127.0.0.1 and an ephemeral port, its client, and the platform's spawner, which `layerTest` does not
 * declare. `layerTest` is built from the same `NodeServices.layer`, so the merge builds the platform services once.
 */
const Live = Layer.merge(NodeHttpServer.layerTest, NodeServices.layer);

const named = (spans: ReadonlyArray<OtlpExportedSpan>, name: string): OtlpExportedSpan => {
	const found = spans.find((span) => span.name === name);
	if (found === undefined) return assert.fail(`no exported span named ${name}; got ${spans.map((s) => s.name)}`);
	return found;
};

const hasSpan = (name: string) => (spans: ReadonlyArray<OtlpExportedSpan>) => spans.some((span) => span.name === name);

/** A minimal OTLP JSON trace payload of one root span. */
const tracePayload = (name: string) => ({
	resourceSpans: [{ scopeSpans: [{ spans: [{ name, spanId: "aa", parentSpanId: "", status: {} }] }] }],
});

describe("OtlpCollector", () => {
	it.live(
		"collects the span tree and the log record a child process exports to its endpoint",
		() =>
			Effect.gen(function* () {
				const collector = yield* OtlpCollector.make;
				assert.match(collector.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
				const result = yield* SourceProcess.run(CHILD, { env: { OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint } });
				assert.strictEqual(result.exitCode, 0, result.stderr);

				const spans = yield* collector.spansUntil(hasSpan("child.run"), { timeout: "10 seconds" });
				const run = named(spans, "child.run");
				const step = named(spans, "child.step");
				assert.isUndefined(run.parentSpanId);
				assert.strictEqual(step.parentSpanId, run.spanId);
				assert.deepStrictEqual(OtlpCollector.ancestorNames(spans, step), ["child.run"]);
				assert.strictEqual(step.attributes["child.items"], 2);
				assert.strictEqual(step.status.code, 0);

				const logs = yield* collector.logsUntil((logs) => logs.length > 0, { timeout: "10 seconds" });
				assert.lengthOf(logs, 1);
				assert.strictEqual(logs[0]?.body, "child.step ran");
				assert.strictEqual(logs[0]?.severityText, "Warn");
				assert.strictEqual(logs[0]?.attributes["child.attempt"], 1);
			}).pipe(Effect.scoped, Effect.provide(Live)),
		30_000,
	);

	it.live("decompresses a gzip export from an in-process exporter over real loopback HTTP", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			const exporter = Otlp.layerJson({
				baseUrl: collector.endpoint,
				compression: "gzip",
				resource: { serviceName: "gzip", serviceVersion: "1.2.3" },
			}).pipe(Layer.provide(FetchHttpClient.layer));
			// Releasing the exporter's layer at the end of the provide flushes what it holds.
			yield* Effect.void.pipe(
				Effect.withSpan("gzip.child", { kind: "client" }),
				Effect.withSpan("gzip.parent"),
				Effect.provide(exporter),
			);
			const spans = yield* collector.spansUntil(hasSpan("gzip.parent"), { timeout: "10 seconds" });
			const child = named(spans, "gzip.child");
			const parent = named(spans, "gzip.parent");
			assert.deepStrictEqual(OtlpCollector.ancestorNames(spans, child), ["gzip.parent"]);
			assert.strictEqual(child.resource["service.name"], "gzip");
			assert.strictEqual(child.resource["service.version"], "1.2.3");
			assert.strictEqual(child.kind, "client");
			assert.strictEqual(parent.kind, "internal");
			assert.isTrue(child.startTimeUnixNano > 1_600_000_000_000_000_000n, "a real epoch time, in nanoseconds");
			assert.isTrue(child.endTimeUnixNano >= child.startTimeUnixNano);
			assert.isTrue(parent.startTimeUnixNano <= child.startTimeUnixNano, "the parent started first");
			// raw is typed with the OTLP/JSON field names, so a field the flattened shape does not read needs no cast.
			assert.strictEqual(child.raw.name, "gzip.child");
			assert.isString(child.raw.traceId);
			assert.strictEqual(child.raw.traceId, parent.raw.traceId);
			assert.strictEqual(child.raw.parentSpanId, parent.spanId);
			assert.deepStrictEqual(child.raw.links, []);
			assert.strictEqual(child.raw.kind, 3);
			const requests = yield* collector.requests;
			assert.isTrue(requests.some((request) => request.url === "/v1/traces" && request.path === "/v1/traces"));
		}).pipe(Effect.scoped, Effect.provide(Live)),
	);

	it.live("answers a body that is not JSON 400 and another method 405, and keeps neither", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			const bad = yield* HttpClient.post("/v1/traces", {
				body: HttpBody.text("\u0000not json", "application/x-protobuf"),
			});
			assert.strictEqual(bad.status, 400);
			const get = yield* HttpClient.get("/v1/traces");
			assert.strictEqual(get.status, 405);
			assert.deepStrictEqual(yield* collector.requests, []);
			// Control: a JSON payload on the same path is answered 200 and kept.
			const good = yield* HttpClient.post("/v1/traces?x=1", { body: HttpBody.jsonUnsafe(tracePayload("posted")) });
			assert.strictEqual(good.status, 200);
			assert.deepStrictEqual(
				(yield* collector.spans).map((span) => span.name),
				["posted"],
			);
			// The request target is kept as received; the path drops the query a sender added.
			assert.deepStrictEqual(
				(yield* collector.requests).map(({ url, path }) => ({ url, path })),
				[{ url: "/v1/traces?x=1", path: "/v1/traces" }],
			);
		}).pipe(Effect.scoped, Effect.provide(Live)),
	);

	it.live("reads a payload with no resource, kind or times as empty, unspecified and zero", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			yield* HttpClient.post("/v1/traces", { body: HttpBody.jsonUnsafe(tracePayload("bare")) });
			const [bare] = yield* collector.spans;
			assert.deepStrictEqual(bare?.resource, {});
			assert.strictEqual(bare?.kind, "unspecified");
			assert.strictEqual(bare?.startTimeUnixNano, 0n);
			assert.strictEqual(bare?.endTimeUnixNano, 0n);
		}).pipe(Effect.scoped, Effect.provide(Live)),
	);

	it.live("spansUntil fails OtlpCollectorTimeout naming what did arrive, once its timeout passes", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			yield* HttpClient.post("/v1/traces", { body: HttpBody.jsonUnsafe(tracePayload("arrived")) });
			// Control: a predicate that holds answers at once.
			assert.lengthOf(yield* collector.spansUntil(hasSpan("arrived"), { timeout: "5 seconds" }), 1);
			const error = yield* Effect.flip(collector.spansUntil(hasSpan("never"), { timeout: "50 millis" }));
			assert.strictEqual(error._tag, "OtlpCollectorTimeout");
			assert.strictEqual(error.signal, "spans");
			assert.include(error.message, "spans so far: arrived");
			const logs = yield* Effect.flip(collector.logsUntil((logs) => logs.length > 0, { timeout: "50 millis" }));
			assert.strictEqual(logs.signal, "logs");
			assert.include(logs.message, "logs so far: none");
		}).pipe(Effect.scoped, Effect.provide(Live)),
	);

	it.live("spansUntil wakes on an export that arrives after it started waiting", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			let firstCheck: () => void = () => undefined;
			const checked = new Promise<void>((resolve) => {
				firstCheck = resolve;
			});
			const waiting = yield* collector
				.spansUntil(
					(spans) => {
						firstCheck();
						return hasSpan("later")(spans);
					},
					{ timeout: "10 seconds" },
				)
				.pipe(Effect.forkChild);
			// The predicate has run against the empty collector, so the wait is subscribed before the export lands.
			yield* Effect.promise(() => checked);
			yield* HttpClient.post("/v1/traces", { body: HttpBody.jsonUnsafe(tracePayload("later")) });
			const spans = yield* Fiber.join(waiting);
			assert.deepStrictEqual(
				spans.map((span) => span.name),
				["later"],
			);
		}).pipe(Effect.scoped, Effect.provide(Live)),
	);

	it.live("with runs its callback against a fresh collector and answers what it returns", () =>
		Effect.gen(function* () {
			const names = yield* OtlpCollector.with((collector) =>
				Effect.andThen(
					HttpClient.post("/v1/traces", { body: HttpBody.jsonUnsafe(tracePayload("inside")) }),
					Effect.map(collector.spans, (spans) => spans.map((span) => span.name)),
				),
			);
			assert.deepStrictEqual(names, ["inside"]);
		}).pipe(Effect.provide(Live)),
	);

	describe("refusingEndpoint", () => {
		const post = (url: string) => Effect.tryPromise(() => fetch(`${url}/v1/traces`, { method: "POST", body: "{}" }));

		it.live("answers a loopback URL that refuses the connection", () =>
			Effect.gen(function* () {
				const endpoint = yield* OtlpCollector.refusingEndpoint(NodeHttpServer.layerTest);
				assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
				const error = yield* Effect.flip(post(endpoint));
				const cause = (error.cause as { readonly cause?: { readonly code?: unknown } } | undefined)?.cause;
				assert.strictEqual(cause?.code, "ECONNREFUSED");
			}),
		);

		it.live("never shares the server a test already provides: the collector beside it still serves", () =>
			Effect.gen(function* () {
				const collector = yield* OtlpCollector.make;
				const endpoint = yield* OtlpCollector.refusingEndpoint(NodeHttpServer.layerTest);
				assert.notStrictEqual(endpoint, collector.endpoint);
				// Control: the same POST to the live collector is answered.
				assert.strictEqual((yield* post(collector.endpoint)).status, 200);
				yield* Effect.flip(post(endpoint));
			}).pipe(Effect.scoped, Effect.provide(Live)),
		);
	});

	describe("layerServer", () => {
		/** One layer for every form: `with` and `make` read its `HttpServer`, `refusingEndpoint()` its server layer. */
		const Served = OtlpCollector.layerServer(NodeHttpServer.layerTest);
		const post = (url: string) => Effect.tryPromise(() => fetch(`${url}/v1/traces`, { method: "POST", body: "{}" }));
		/** The system error code under a failed `fetch`: `fetch` rejects a `TypeError` whose cause is the socket error. */
		const refusedCode = (error: { readonly cause?: unknown }) =>
			(error.cause as { readonly cause?: { readonly code?: unknown } } | undefined)?.cause?.code;

		it.effect("types the no-argument form as reading OtlpCollectorServer, with no typed failure", () =>
			Effect.sync(() => {
				assertSame<
					ReturnType<typeof OtlpCollector.refusingEndpoint<never, never>>,
					Effect.Effect<string, never, never>
				>();
				const fromContext = OtlpCollector.refusingEndpoint();
				assertSame<typeof fromContext, Effect.Effect<string, never, OtlpCollectorServer>>();
			}),
		);

		it.live("with collects under it as under the bare server layer", () =>
			Effect.gen(function* () {
				const names = yield* OtlpCollector.with((collector) =>
					Effect.andThen(
						HttpClient.post("/v1/traces", { body: HttpBody.jsonUnsafe(tracePayload("served")) }),
						Effect.map(collector.spans, (spans) => spans.map((span) => span.name)),
					),
				);
				assert.deepStrictEqual(names, ["served"]);
			}).pipe(Effect.provide(Served)),
		);

		it.live("refusingEndpoint() answers a loopback URL whose connection is refused, not answered", () =>
			Effect.gen(function* () {
				const endpoint = yield* OtlpCollector.refusingEndpoint();
				assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
				const error = yield* Effect.flip(post(endpoint));
				assert.strictEqual(refusedCode(error), "ECONNREFUSED");
				// An exporter's client fails on the connect, with no status to read.
				const failure = yield* Effect.flip(
					HttpClient.post(`${endpoint}/v1/traces`, { body: HttpBody.jsonUnsafe(tracePayload("lost")) }).pipe(
						Effect.provide(FetchHttpClient.layer),
					),
				);
				assert.strictEqual(failure.reason._tag, "TransportError");
			}).pipe(Effect.provide(Served)),
		);

		it.live("refusingEndpoint() opens and closes a server of its own on every call, beside a live collector", () =>
			Effect.gen(function* () {
				const collector = yield* OtlpCollector.make;
				const first = yield* OtlpCollector.refusingEndpoint();
				const second = yield* OtlpCollector.refusingEndpoint();
				assert.notStrictEqual(first, collector.endpoint);
				assert.notStrictEqual(second, collector.endpoint);
				assert.strictEqual(refusedCode(yield* Effect.flip(post(first))), "ECONNREFUSED");
				assert.strictEqual(refusedCode(yield* Effect.flip(post(second))), "ECONNREFUSED");
				// Control: the same POST to the provided server's collector is answered.
				assert.strictEqual((yield* post(collector.endpoint)).status, 200);
			}).pipe(Effect.scoped, Effect.provide(Served)),
		);

		it.live("supplies what the server layer required, so refusingEndpoint() needs nothing more", () =>
			Effect.gen(function* () {
				const built = yield* Ref.make(0);
				const counted = Layer.unwrap(
					Effect.as(
						Ref.update(built, (n) => n + 1),
						NodeHttpServer.layerTest,
					),
				);
				const marker = Layer.succeed(Marker, "supplied");
				const needsMarker = Layer.unwrap(Effect.as(Marker, counted));
				const endpoint = yield* OtlpCollector.refusingEndpoint().pipe(
					Effect.provide(OtlpCollector.layerServer(needsMarker).pipe(Layer.provide(marker))),
				);
				assert.strictEqual(refusedCode(yield* Effect.flip(post(endpoint))), "ECONNREFUSED");
				// Once for the provided HttpServer, once for the refused one.
				assert.strictEqual(yield* Ref.get(built), 2);
			}),
		);
	});

	describe("endpoint", () => {
		const fakeServer = (address: NetAddress.SocketAddress) =>
			Layer.succeed(HttpServer.HttpServer, HttpServer.make({ serve: () => Effect.void, address }));

		it.effect("reaches a server bound to every interface through 127.0.0.1", () =>
			Effect.gen(function* () {
				const collector = yield* OtlpCollector.make;
				assert.strictEqual(collector.endpoint, "http://127.0.0.1:4318");
			}).pipe(
				Effect.scoped,
				Effect.provide(fakeServer(NetAddress.inetAddressUnsafe(NetAddress.ipv4Unspecified, 4318))),
			),
		);

		it.effect("keeps a concrete address as it is", () =>
			Effect.gen(function* () {
				const collector = yield* OtlpCollector.make;
				assert.strictEqual(collector.endpoint, "http://10.1.2.3:4318");
			}).pipe(Effect.scoped, Effect.provide(fakeServer(NetAddress.inetAddressFromIpStringUnsafe("10.1.2.3", 4318)))),
		);

		it.effect("dies on a Unix socket server", () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(OtlpCollector.make);
				assert.isTrue(exit._tag === "Failure");
				if (exit._tag === "Failure") assert.include(String(exit.cause), "needs a TCP HttpServer");
			}).pipe(Effect.scoped, Effect.provide(fakeServer(NetAddress.unixPathAddress("/tmp/otlp.sock")))),
		);
	});
});

describe("OtlpCollector.ancestors", () => {
	const span = (name: string, spanId: string, parentSpanId?: string): OtlpExportedSpan => ({
		name,
		spanId,
		parentSpanId,
		resource: {},
		kind: "internal",
		startTimeUnixNano: 0n,
		endTimeUnixNano: 0n,
		raw: {},
		status: { code: 0, message: undefined },
		attributes: {},
		events: [],
	});
	const root = span("cli.main", "1");
	const run = span("jobs.run", "2", "1");
	const step = span("jobs.step", "3", "2");
	const remote = span("remote.child", "4", "ff");

	it("walks parentSpanId links nearest first, root last, never including the span itself", () => {
		assert.deepStrictEqual(OtlpCollector.ancestorNames([step, run, root], step), ["jobs.run", "cli.main"]);
		assert.deepStrictEqual(OtlpCollector.ancestors([step, run, root], root), []);
	});

	it("stops at the first ancestor named until, answering it last", () => {
		assert.deepStrictEqual(OtlpCollector.ancestorNames([root, run, step], step, { until: "jobs.run" }), ["jobs.run"]);
	});

	it("stops at a parent not among the spans, and at a cycle", () => {
		assert.deepStrictEqual(OtlpCollector.ancestors([root, remote], remote), []);
		assert.deepStrictEqual(OtlpCollector.ancestorNames([run, step], step), ["jobs.run"]);
		const a = span("a", "a", "b");
		const b = span("b", "b", "a");
		assert.deepStrictEqual(OtlpCollector.ancestorNames([a, b], a), ["b"]);
	});

	it("matches by id, so two spans of one name are never confused", () => {
		const first = span("same", "x");
		const second = span("same", "y", "x");
		const leaf = span("leaf", "z", "y");
		assert.deepStrictEqual(
			OtlpCollector.ancestors([first, second, leaf], leaf).map((ancestor) => ancestor.spanId),
			["y", "x"],
		);
	});
});
