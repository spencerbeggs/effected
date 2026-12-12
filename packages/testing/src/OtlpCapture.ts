import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

/**
 * One exported OTLP attribute set, flattened: each value is the string, number or boolean the payload carried, read
 * from its `stringValue`, `intValue`, `doubleValue` or `boolValue`. An `intValue` keeps the
 * type the payload gave it: a number, or a decimal string for a value past the safe-integer range.
 * Imported from `@effected/plugin/testing`.
 *
 * @public
 */
export type OtlpAttributes = Readonly<Record<string, unknown>>;

/**
 * One span as the OTLP JSON payload exported it: what `OtlpCollector` reads back. Imported from
 * `@effected/plugin/testing`.
 *
 * @public
 */
export interface OtlpExportedSpan {
	readonly name: string;
	readonly spanId: string;
	/** The parent span's id, `undefined` for a root span. */
	readonly parentSpanId: string | undefined;
	/** The span's status code (`0` unset, `2` error) and its message, `undefined` when the payload has none. */
	readonly status: { readonly code: number; readonly message: string | undefined };
	readonly attributes: OtlpAttributes;
	readonly events: ReadonlyArray<{ readonly name: string; readonly attributes: OtlpAttributes }>;
}

/**
 * One log record as the OTLP JSON payload exported it: what `OtlpCollector` reads back. Imported from
 * `@effected/plugin/testing`.
 *
 * @public
 */
export interface OtlpExportedLog {
	readonly body: unknown;
	readonly severityText: string;
	readonly attributes: OtlpAttributes;
}

interface KeyValue {
	readonly key: string;
	readonly value: Record<string, unknown>;
}

const attributeValue = (value: Record<string, unknown>): unknown =>
	value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue ?? value;

const flatten = (attributes: ReadonlyArray<KeyValue> | undefined): OtlpAttributes =>
	Object.fromEntries((attributes ?? []).map((kv) => [kv.key, attributeValue(kv.value)]));

/** One OTLP JSON request as a collector received it: where it was posted and its decoded body. */
export interface OtlpRequest {
	readonly url: string;
	readonly body: unknown;
}

/** Every span in the requests posted to a `/v1/traces` URL, in export order, flattened. */
export const exportedSpans = (requests: ReadonlyArray<OtlpRequest>): ReadonlyArray<OtlpExportedSpan> =>
	requests
		.filter((request) => request.url.endsWith("/v1/traces"))
		.flatMap((request) =>
			// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
			((request.body as any)?.resourceSpans ?? []).flatMap((resource: any) =>
				// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
				(resource.scopeSpans ?? []).flatMap((scope: any) =>
					// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
					(scope.spans ?? []).map((span: any) => ({
						name: span.name,
						spanId: span.spanId,
						parentSpanId: span.parentSpanId === "" ? undefined : span.parentSpanId,
						status: { code: span.status?.code ?? 0, message: span.status?.message },
						attributes: flatten(span.attributes),
						events: (span.events ?? []).map((event: { name: string; attributes?: ReadonlyArray<KeyValue> }) => ({
							name: event.name,
							attributes: flatten(event.attributes),
						})),
					})),
				),
			),
		);

/** Every log record in the requests posted to a `/v1/logs` URL, in export order, flattened. */
export const exportedLogs = (requests: ReadonlyArray<OtlpRequest>): ReadonlyArray<OtlpExportedLog> =>
	requests
		.filter((request) => request.url.endsWith("/v1/logs"))
		.flatMap((request) =>
			// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
			((request.body as any)?.resourceLogs ?? []).flatMap((resource: any) =>
				// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
				(resource.scopeLogs ?? []).flatMap((scope: any) =>
					// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
					(scope.logRecords ?? []).map((record: any) => ({
						body: record.body === undefined ? undefined : attributeValue(record.body),
						severityText: record.severityText,
						attributes: flatten(record.attributes),
					})),
				),
			),
		);

/**
 * A loopback collector for core's OTLP JSON exporter: an `HttpClient` that answers every request with `200 {}` and
 * keeps its decoded body, so a test can read what would have left the machine.
 *
 * @remarks
 * Provide {@link OtlpCapture.layer} to `Otlp.layerJson` as its client, flush or release the exporter, then read
 * {@link OtlpCapture.spans} and {@link OtlpCapture.logs}. Each `make` captures on its own.
 *
 * @public
 */
export class OtlpCapture {
	/** Every body posted, decoded as JSON, with the URL it went to, in order. */
	readonly requests: Array<OtlpRequest> = [];

	/** The client the exporter sends through. */
	readonly layer: Layer.Layer<HttpClient.HttpClient>;

	private constructor() {
		this.layer = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					const body = request.body;
					const text = body._tag === "Uint8Array" ? new TextDecoder().decode(body.body) : "null";
					this.requests.push({ url: request.url, body: JSON.parse(text) });
					return HttpClientResponse.fromWeb(request, new Response("{}", { status: 200 }));
				}),
			),
		);
	}

	/** A fresh collector. */
	static readonly make = (): OtlpCapture => new OtlpCapture();

	/** Every span posted to a `/v1/traces` URL so far, in export order. */
	get spans(): ReadonlyArray<OtlpExportedSpan> {
		return exportedSpans(this.requests);
	}

	/** Every log record posted to a `/v1/logs` URL so far, in export order. */
	get logs(): ReadonlyArray<OtlpExportedLog> {
		return exportedLogs(this.requests);
	}
}
