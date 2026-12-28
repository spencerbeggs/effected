import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as Layer from "effect/Layer";
import { NetAddress } from "effect/net";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { walkAncestors } from "./internal/ancestors.js";
import type { OtlpExportedLog, OtlpExportedSpan, OtlpRequest } from "./OtlpCapture.js";
import { exportedLogs, exportedSpans, pathOf } from "./OtlpCapture.js";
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

/** The base URL of a TCP server, reached through `127.0.0.1` when it listens on every interface; dies on a socket. */
const endpointOf = (server: HttpServer.HttpServer["Service"], caller: string): Effect.Effect<string> =>
	Effect.gen(function* () {
		const address = server.address;
		if (NetAddress.isUnixPathAddress(address)) {
			return yield* Effect.die(new Error(`${caller} needs a TCP HttpServer, not a Unix socket`));
		}
		const url = yield* Effect.fromResult(NetAddress.toUrl(address)).pipe(Effect.orDie);
		if (NetAddress.isUnspecified(address.address)) url.hostname = NetAddress.formatIp(NetAddress.ipv4Loopback);
		return url.origin;
	});

/** Answers every POST with `200 {}` and keeps its decoded body; anything it cannot read is a `400`, kept nowhere. */
const collect = (requests: SubscriptionRef.SubscriptionRef<ReadonlyArray<OtlpRequest>>) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest.HttpServerRequest;
		if (request.method !== "POST") return HttpServerResponse.empty({ status: 405 });
		const decoded = Option.flatMap(yield* bodyText(request), parseJson);
		if (Option.isNone(decoded)) return HttpServerResponse.empty({ status: 400 });
		const kept: OtlpRequest = { url: request.url, path: pathOf(request.url), body: decoded.value };
		yield* SubscriptionRef.update(requests, (sofar) => [...sofar, kept]);
		return HttpServerResponse.jsonUnsafe({});
	});

/** Build `server` in a memo map of its own, read its endpoint, and close it, so nothing listens there any more. */
const refused = <E, R>(
	server: Layer.Layer<HttpServer.HttpServer, E, R>,
): Effect.Effect<string, E, Exclude<R, Scope.Scope>> =>
	Effect.scoped(
		Effect.gen(function* () {
			const scope = yield* Scope.Scope;
			const context = yield* Layer.buildWithMemoMap(server, Layer.makeMemoMapUnsafe(), scope);
			return yield* endpointOf(Context.get(context, HttpServer.HttpServer), "OtlpCollector.refusingEndpoint");
		}),
	);

/**
 * The server layer an {@link OtlpCollector} test provides, kept so `OtlpCollector.refusingEndpoint()` can build a
 * server of its own from it. Imported from `@effected/plugin/testing`.
 *
 * @remarks
 * Provide it through {@link OtlpCollector.layerServer}, which provides the `HttpServer` beside it, rather than by
 * hand. `layer` needs nothing in `R`: the services the server layer required were supplied when it was provided.
 *
 * @public
 */
export class OtlpCollectorServer extends Context.Service<
	OtlpCollectorServer,
	{
		/** The server layer, its requirements already supplied; its build failure is typed `unknown`. */
		readonly layer: Layer.Layer<HttpServer.HttpServer, unknown>;
	}
>()("@effected/testing/OtlpCollectorServer") {}

/**
 * A real OTLP/HTTP JSON collector on a loopback port, for a test whose program exports from another process: a CLI,
 * an MCP server or a language server started as a child, pointed at {@link OtlpCollector.endpoint} through
 * `OTEL_EXPORTER_OTLP_ENDPOINT`. Imported from `@effected/plugin/testing`.
 *
 * @remarks
 * {@link OtlpCollector.make} serves on the `HttpServer` in `R`, so the test provides the platform's server.
 * `NodeHttpServer.layerTest` from `@effect/platform-node` listens on `127.0.0.1` on a port the system picks, which is
 * the form to use. The collector holds the server's one handler, so give each collector its own server. Provide it
 * as `OtlpCollector.layerServer(NodeHttpServer.layerTest)` when the same test also needs an endpoint that refuses
 * connections: {@link OtlpCollector.(refusingEndpoint:1)} then reads the server layer from context too.
 *
 * `NodeHttpServer.layerTest` also provides `FileSystem`, `Path` and an `HttpClient`, but its type declares no
 * `ChildProcessSpawner`, so a test that spawns its child merges `NodeServices.layer` beside it:
 * `Layer.merge(NodeHttpServer.layerTest, NodeServices.layer)`. That builds the platform services once, not twice:
 * `layerTest` is built from the same `NodeServices.layer`, and a layer is memoized by reference within one provide.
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
	/**
	 * Every request kept so far, in arrival order: its request target as received (`url`, which carries a query string
	 * only if the sender added one, and an OTLP exporter adds none), its `path` with no query string, and its decoded
	 * body. Filter on `path`.
	 */
	readonly requests: Effect.Effect<ReadonlyArray<OtlpRequest>>;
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
			const endpoint = yield* endpointOf(server, "OtlpCollector.make");
			const requests = yield* SubscriptionRef.make<ReadonlyArray<OtlpRequest>>([]);
			yield* server.serve(collect(requests));
			return new OtlpCollector({ endpoint, requests });
		},
	);

	/**
	 * Provide the `HttpServer` built from `server` together with {@link OtlpCollectorServer}, which holds `server` itself,
	 * so {@link OtlpCollector.with}, {@link OtlpCollector.make} and the no-argument
	 * {@link OtlpCollector.(refusingEndpoint:1)} all work under the one provided layer.
	 *
	 * @remarks
	 * Pass `NodeHttpServer.layerTest`. This layer provides everything `server` provides (for `layerTest`, its test
	 * `HttpClient`, `FileSystem` and `Path` too), built once, as `server` alone would be.
	 * The {@link OtlpCollectorServer} it provides keeps `server` with the services it required already supplied, so
	 * `refusingEndpoint()` can build another server from it later and needs nothing more in `R`.
	 *
	 * Bind the result to a `const` once: a layer is memoized by reference.
	 */
	static readonly layerServer = <ROut, E, R>(
		server: Layer.Layer<ROut | HttpServer.HttpServer, E, R>,
	): Layer.Layer<ROut | HttpServer.HttpServer | OtlpCollectorServer, E, R> =>
		Layer.merge(
			server,
			Layer.effect(
				OtlpCollectorServer,
				Effect.map(Effect.context<R>(), (context) =>
					OtlpCollectorServer.of({ layer: Layer.provide(server, Layer.succeedContext(context)) }),
				),
			),
		);

	/**
	 * An OTLP endpoint URL that refuses connections, for a test of a program whose exporter cannot reach its collector,
	 * built from the server layer that {@link OtlpCollector.layerServer} provided.
	 *
	 * @remarks
	 * It reads {@link OtlpCollectorServer} from `R` and then does what {@link OtlpCollector.(refusingEndpoint:2)} does
	 * with that layer: builds a server of its own, reads its port and closes it before it answers the URL. So a test
	 * that provides `OtlpCollector.layerServer(NodeHttpServer.layerTest)` for {@link OtlpCollector.with} gets a refused
	 * endpoint under the same layer, without naming the server again. Each call opens and closes a server of its own.
	 *
	 * The test built the same layer once already when it provided it, so a failure to build it again is a defect, not a
	 * typed error. Dies when the server listens on a Unix socket, as {@link OtlpCollector.make} does.
	 */
	static refusingEndpoint(): Effect.Effect<string, never, OtlpCollectorServer>;
	/**
	 * An OTLP endpoint URL that refuses connections, for a test of a program whose exporter cannot reach its collector.
	 *
	 * @remarks
	 * It builds `server` (pass `NodeHttpServer.layerTest`, the layer a collector test already uses) in a memo map of its
	 * own, so it never shares a server the test provides elsewhere, reads the port the system gave it, then closes the
	 * server's scope before it answers the URL, such as `http://127.0.0.1:54321`.
	 *
	 * The guarantee: when the effect succeeds nothing listens on that port, so a connection to it is refused at once,
	 * on every platform, with no timeout to wait through. The port is free again, so the system may later hand it to
	 * another listener: use the URL in the test that asked for it, and assert that the export failed, never which error
	 * code it failed with.
	 *
	 * Dies when `server` listens on a Unix socket, as {@link OtlpCollector.make} does.
	 */
	static refusingEndpoint<E, R>(
		server: Layer.Layer<HttpServer.HttpServer, E, R>,
	): Effect.Effect<string, E, Exclude<R, Scope.Scope>>;
	static refusingEndpoint<E, R>(
		server?: Layer.Layer<HttpServer.HttpServer, E, R>,
	): Effect.Effect<string, unknown, unknown> {
		return server === undefined
			? Effect.gen(function* () {
					const { layer } = yield* OtlpCollectorServer;
					return yield* Effect.orDie(refused(layer));
				})
			: refused(server);
	}

	/**
	 * Run `use` with a fresh collector, which stops serving when `use` ends.
	 *
	 * @remarks
	 * Provide `NodeHttpServer.layerTest` for the `HttpServer`, merged with `NodeServices.layer` when `use` spawns a
	 * child: `layerTest` declares `FileSystem`, `Path` and `HttpClient` but no `ChildProcessSpawner`.
	 */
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
