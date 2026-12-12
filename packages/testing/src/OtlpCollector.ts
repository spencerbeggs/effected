import type { Scope } from "effect";
import { Duration, Effect, Option, Schema, Stream, SubscriptionRef } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { NetAddress } from "effect/net";
import { walkAncestors } from "./internal/ancestors.js";
import type { OtlpExportedLog, OtlpExportedSpan, OtlpRequest } from "./OtlpCapture.js";
import { exportedLogs, exportedSpans } from "./OtlpCapture.js";
import type { SpanAncestorsOptions } from "./SpanCapture.js";

/**
 * Options for {@link OtlpCollector.spansUntil} and {@link OtlpCollector.logsUntil}.
 *
 * @public
 */
export interface OtlpCollectorUntilOptions {
	/**
	 * How long to wait for the predicate to hold before failing with {@link OtlpCollectorTimeout}. Real time: under
	 * `it.effect`'s `TestClock` it never fires, so a test that waits on a child's export runs under `it.live`. Keep it
	 * below the test runner's own timeout, or the runner ends the test first.
	 */
	readonly timeout: Duration.Input;
}

/**
 * An {@link OtlpCollector} wait whose predicate never held within its timeout. Imported from
 * `@effected/plugin/testing`.
 *
 * @remarks
 * The message names what had arrived by then: every span name for a span wait, every log body for a log wait.
 *
 * @public
 */
export class OtlpCollectorTimeout extends Schema.TaggedError<OtlpCollectorTimeout>()("OtlpCollectorTimeout", {
	/** Which signal the wait read. */
	signal: Schema.Literals(["spans", "logs"]),
	message: Schema.String,
}) {}

interface CollectorParts {
	readonly endpoint: string;
	readonly requests: SubscriptionRef.SubscriptionRef<ReadonlyArray<OtlpRequest>>;
}

const MESSAGE_SAMPLE = 20;

const sample = (values: ReadonlyArray<string>): string =>
	values.length === 0
		? "none"
		: values.length <= MESSAGE_SAMPLE
			? values.join(", ")
			: `${values.slice(0, MESSAGE_SAMPLE).join(", ")} and ${values.length - MESSAGE_SAMPLE} more`;

const gunzip = (bytes: ArrayBuffer): Promise<Option.Option<string>> =>
	new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")))
		.text()
		.then(Option.some, () => Option.none());

/** The request body as text, gunzipped when the exporter compressed it, or `Option.none()` when it cannot be read. */
const bodyText = (request: HttpServerRequest.HttpServerRequest): Effect.Effect<Option.Option<string>> =>
	request.arrayBuffer.pipe(
		Effect.flatMap((bytes) =>
			request.headers["content-encoding"] === "gzip"
				? Effect.promise(() => gunzip(bytes))
				: Effect.succeed(Option.some(new TextDecoder().decode(bytes))),
		),
		Effect.orElseSucceed(() => Option.none<string>()),
	);

const parseJson = (text: string): Option.Option<unknown> => {
	try {
		return Option.some(JSON.parse(text) as unknown);
	} catch {
		return Option.none();
	}
};

/** Answers every POST with `200 {}` and keeps its decoded body; anything it cannot read is a `400`, kept nowhere. */
const collect = (requests: SubscriptionRef.SubscriptionRef<ReadonlyArray<OtlpRequest>>) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest.HttpServerRequest;
		if (request.method !== "POST") return HttpServerResponse.empty({ status: 405 });
		const decoded = Option.flatMap(yield* bodyText(request), parseJson);
		if (Option.isNone(decoded)) return HttpServerResponse.empty({ status: 400 });
		const url = request.url.split("?")[0] ?? request.url;
		yield* SubscriptionRef.update(requests, (sofar) => [...sofar, { url, body: decoded.value }]);
		return HttpServerResponse.jsonUnsafe({});
	});

/**
 * A real OTLP/HTTP JSON collector on a loopback port, for a test whose program exports from another process: a CLI,
 * an MCP server or a language server started as a child, pointed at {@link OtlpCollector.endpoint} through
 * `OTEL_EXPORTER_OTLP_ENDPOINT`. Imported from `@effected/plugin/testing`.
 *
 * @remarks
 * {@link OtlpCollector.make} serves on the `HttpServer` in `R`, so the test provides the platform's server.
 * `NodeHttpServer.layerTest` from `@effect/platform-node` listens on `127.0.0.1` on a port the system picks, which is
 * the form to use. The collector holds the server's one handler, so give each collector its own server.
 *
 * - Every `POST` is answered `200 {}` and kept, decoded as JSON, gunzipped first when the exporter compressed it
 *   (`OTEL_EXPORTER_OTLP_COMPRESSION=gzip`). A body that is not JSON (an exporter speaking protobuf) is answered
 *   `400` and kept nowhere, and any other method is answered `405`.
 * - {@link OtlpCollector.spans} and {@link OtlpCollector.logs} read what arrived at `/v1/traces` and `/v1/logs` so
 *   far, in arrival order, with every attribute flattened to its plain value.
 * - {@link OtlpCollector.spansUntil} and {@link OtlpCollector.logsUntil} wait for an export to arrive: they check the
 *   predicate against what is there at once and again on every request that arrives, never on a polling timer, and
 *   fail with {@link OtlpCollectorTimeout} once the timeout passes.
 * - An exporter batches, so a span ends long before it is posted: a child exports when its exporter's interval
 *   passes, when it flushes, or when its telemetry layer is released at exit. Wait for the export with `spansUntil`,
 *   or for the child to exit, before reading once.
 * - {@link OtlpCollector.ancestors} walks the collected spans' `parentSpanId` links, as `SpanCapture.ancestors` does
 *   in process.
 *
 * Keep the child's environment hermetic: start it with `PATH`, `OTEL_EXPORTER_OTLP_ENDPOINT` and what the test
 * names, never a spread of the test process's environment, whose `OTEL_*` variables would point it elsewhere.
 *
 * @example
 * ```ts
 * import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { assert, it } from "@effect/vitest";
 * import { OtlpCollector } from "@effected/plugin/testing";
 * import { Effect, Layer } from "effect";
 * import { ChildProcess, ChildProcessSpawner } from "effect/process";
 *
 * it.live("the CLI exports its command span under the run span", () =>
 *   Effect.gen(function* () {
 *     const collector = yield* OtlpCollector.make;
 *     const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
 *     const child = yield* spawner.spawn(
 *       ChildProcess.make(process.execPath, ["./bin/cli.js", "build"], {
 *         env: { PATH: process.env.PATH ?? "", OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint },
 *       }),
 *     );
 *     assert.strictEqual(yield* child.exitCode, 0);
 *     const spans = yield* collector.spansUntil((spans) => spans.some((span) => span.name === "cli.build"), {
 *       timeout: "5 seconds",
 *     });
 *     const build = spans.find((span) => span.name === "cli.build");
 *     if (build === undefined) return assert.fail("no cli.build span");
 *     assert.include(OtlpCollector.ancestorNames(spans, build), "cli.run");
 *   }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeHttpServer.layerTest, NodeServices.layer))),
 * );
 * ```
 *
 * @public
 */
export class OtlpCollector {
	/**
	 * The collector's base URL, such as `http://127.0.0.1:54321`: the value of `OTEL_EXPORTER_OTLP_ENDPOINT` for the
	 * child, or the `baseUrl` of `Otlp.layerJson`. The exporter appends `/v1/traces` and `/v1/logs` itself.
	 */
	readonly endpoint: string;
	/** Every request kept so far, in arrival order: the path it was posted to and its decoded body. */
	readonly requests: Effect.Effect<ReadonlyArray<{ readonly url: string; readonly body: unknown }>>;
	/** Every span exported so far, in arrival order. */
	readonly spans: Effect.Effect<ReadonlyArray<OtlpExportedSpan>>;
	/** Every log record exported so far, in arrival order. */
	readonly logs: Effect.Effect<ReadonlyArray<OtlpExportedLog>>;
	/**
	 * Wait until every span exported so far satisfies `predicate`, and answer those spans.
	 *
	 * @remarks
	 * Event-driven: the predicate is checked at once, then again as each request arrives. Fails with
	 * {@link OtlpCollectorTimeout} once `options.timeout` passes, naming the spans seen by then.
	 */
	readonly spansUntil: (
		predicate: (spans: ReadonlyArray<OtlpExportedSpan>) => boolean,
		options: OtlpCollectorUntilOptions,
	) => Effect.Effect<ReadonlyArray<OtlpExportedSpan>, OtlpCollectorTimeout>;
	/** {@link OtlpCollector.spansUntil} for log records. */
	readonly logsUntil: (
		predicate: (logs: ReadonlyArray<OtlpExportedLog>) => boolean,
		options: OtlpCollectorUntilOptions,
	) => Effect.Effect<ReadonlyArray<OtlpExportedLog>, OtlpCollectorTimeout>;

	private constructor(parts: CollectorParts) {
		const { requests } = parts;
		this.endpoint = parts.endpoint;
		this.requests = SubscriptionRef.get(requests);
		this.spans = Effect.map(this.requests, exportedSpans);
		this.logs = Effect.map(this.requests, exportedLogs);
		const until =
			<A>(
				signal: "spans" | "logs",
				read: (sofar: ReadonlyArray<OtlpRequest>) => ReadonlyArray<A>,
				name: (a: A) => string,
			) =>
			(predicate: (values: ReadonlyArray<A>) => boolean, options: OtlpCollectorUntilOptions) => {
				const timedOut = Effect.flatMap(SubscriptionRef.get(requests), (sofar) =>
					Effect.fail(
						OtlpCollectorTimeout.make({
							signal,
							message: `no ${signal} matched within ${Duration.format(Duration.fromInputUnsafe(options.timeout))}; ${signal} so far: ${sample(read(sofar).map(name))}`,
						}),
					),
				);
				return SubscriptionRef.changes(requests).pipe(
					Stream.map(read),
					Stream.filter(predicate),
					Stream.runHead,
					Effect.flatMap(Option.match({ onNone: () => timedOut, onSome: Effect.succeed })),
					Effect.timeoutOrElse({ duration: options.timeout, orElse: () => timedOut }),
				);
			};
		this.spansUntil = until("spans", exportedSpans, (span) => span.name);
		this.logsUntil = until("logs", exportedLogs, (log) =>
			typeof log.body === "string" ? log.body : JSON.stringify(log.body),
		);
	}

	/**
	 * Start a collector on the `HttpServer` in `R`, serving for the life of the current scope.
	 *
	 * @remarks
	 * Dies when the server listens on a Unix socket, which an OTLP/HTTP exporter cannot reach by URL. A server bound
	 * to every interface (`0.0.0.0` or `::`) is reached through `127.0.0.1`.
	 */
	static readonly make: Effect.Effect<OtlpCollector, never, HttpServer.HttpServer | Scope.Scope> = Effect.gen(
		function* () {
			const server = yield* HttpServer.HttpServer;
			const address = server.address;
			if (NetAddress.isUnixPathAddress(address)) {
				return yield* Effect.die(new Error("OtlpCollector.make needs a TCP HttpServer, not a Unix socket"));
			}
			const url = yield* Effect.fromResult(NetAddress.toUrl(address)).pipe(Effect.orDie);
			if (NetAddress.isUnspecified(address.address)) url.hostname = NetAddress.formatIp(NetAddress.ipv4Loopback);
			const requests = yield* SubscriptionRef.make<ReadonlyArray<OtlpRequest>>([]);
			yield* server.serve(collect(requests));
			return new OtlpCollector({ endpoint: url.origin, requests });
		},
	);

	/** Run `use` with a fresh collector, which stops serving when `use` ends. */
	static readonly with = <A, E, R>(
		use: (collector: OtlpCollector) => Effect.Effect<A, E, R>,
	): Effect.Effect<A, E, Exclude<R, Scope.Scope> | HttpServer.HttpServer> =>
		Effect.scoped(Effect.flatMap(OtlpCollector.make, use));

	/**
	 * The ancestors of `span` among `spans`, nearest first and root last, found by span id: `SpanCapture.ancestors`
	 * over exported spans.
	 *
	 * @remarks
	 * `spans` is one read of a collector. The walk follows each span's `parentSpanId` to the span in `spans` that has
	 * it, and ends at a span with no parent, at a parent that is not in `spans` (one not exported yet, or one from
	 * another process that never exported to this collector), at the first ancestor named `options.until`, or at a
	 * span it has already passed. It never includes `span` itself.
	 */
	static readonly ancestors = (
		spans: ReadonlyArray<OtlpExportedSpan>,
		span: OtlpExportedSpan,
		options?: SpanAncestorsOptions,
	): ReadonlyArray<OtlpExportedSpan> =>
		walkAncestors(spans, span, (candidate) => candidate.parentSpanId, options?.until);

	/** The names of {@link OtlpCollector.ancestors}, nearest first and root last. */
	static readonly ancestorNames = (
		spans: ReadonlyArray<OtlpExportedSpan>,
		span: OtlpExportedSpan,
		options?: SpanAncestorsOptions,
	): ReadonlyArray<string> => OtlpCollector.ancestors(spans, span, options).map((ancestor) => ancestor.name);
}
