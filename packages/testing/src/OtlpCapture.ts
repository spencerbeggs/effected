import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";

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
 * An exported span's kind, read from the payload's numeric `kind`: the names `Tracer.SpanKind` uses, plus
 * `unspecified` for `0`, a missing kind or a number OTLP does not define. Imported from `@effected/plugin/testing`.
 *
 * @public
 */
export type OtlpSpanKind = "unspecified" | "internal" | "server" | "client" | "producer" | "consumer";

/**
 * One attribute value in its OTLP/JSON `AnyValue` form, as an exporter sends it: one field is set. A 64-bit
 * `intValue` is a decimal string (a lenient exporter may send a number), and `bytesValue` is base64. Imported from
 * `@effected/plugin/testing`.
 *
 * @public
 */
export interface OtlpAnyValue {
	readonly stringValue?: string;
	readonly boolValue?: boolean;
	readonly intValue?: string | number;
	readonly doubleValue?: number;
	readonly arrayValue?: { readonly values?: ReadonlyArray<OtlpAnyValue> };
	readonly kvlistValue?: { readonly values?: ReadonlyArray<OtlpKeyValue> };
	readonly bytesValue?: string;
}

/**
 * One attribute in its OTLP/JSON form: a key and its {@link OtlpAnyValue}. Imported from `@effected/plugin/testing`.
 *
 * @public
 */
export interface OtlpKeyValue {
	readonly key: string;
	readonly value: OtlpAnyValue;
}

/**
 * A span object exactly as an OTLP/JSON trace payload carried it, with the field names of the OTLP/JSON encoding:
 * what {@link OtlpExportedSpan.raw} holds. Imported from `@effected/plugin/testing`.
 *
 * @remarks
 * Every field is optional, because an exporter leaves out a field at its default value (an empty `parentSpanId`, a
 * `0` `flags`, an empty list), and another field an exporter adds is kept under its own key. The shape is read, never
 * validated: a payload that breaks the encoding arrives as it was sent. Ids are hex strings, and the `*UnixNano`
 * times are decimal strings (a number from a lenient exporter).
 *
 * @public
 */
export interface OtlpRawSpan {
	readonly traceId?: string;
	readonly spanId?: string;
	/** The W3C `tracestate` of the span's context. */
	readonly traceState?: string;
	/** The parent span's id; absent or `""` for a root span. */
	readonly parentSpanId?: string;
	/** The W3C trace flags in the low 8 bits, with the remote-parent bits above them. */
	readonly flags?: number;
	readonly name?: string;
	/** `0` unspecified, `1` internal, `2` server, `3` client, `4` producer, `5` consumer. */
	readonly kind?: number;
	readonly startTimeUnixNano?: string | number;
	readonly endTimeUnixNano?: string | number;
	readonly attributes?: ReadonlyArray<OtlpKeyValue>;
	readonly droppedAttributesCount?: number;
	readonly events?: ReadonlyArray<{
		readonly timeUnixNano?: string | number;
		readonly name?: string;
		readonly attributes?: ReadonlyArray<OtlpKeyValue>;
		readonly droppedAttributesCount?: number;
	}>;
	readonly droppedEventsCount?: number;
	/** The spans this one links to, each by its trace and span id. */
	readonly links?: ReadonlyArray<{
		readonly traceId?: string;
		readonly spanId?: string;
		readonly traceState?: string;
		readonly attributes?: ReadonlyArray<OtlpKeyValue>;
		readonly droppedAttributesCount?: number;
		readonly flags?: number;
	}>;
	readonly droppedLinksCount?: number;
	/** `code` is `0` unset, `1` ok or `2` error. */
	readonly status?: { readonly message?: string; readonly code?: number };
	readonly [field: string]: unknown;
}

/**
 * One span as the OTLP JSON payload exported it: what `OtlpCollector` reads back. Imported from
 * `@effected/plugin/testing`.
 *
 * @public
 */
export interface OtlpExportedSpan {
	readonly name: string;
	readonly spanId: string;
	/**
	 * The attributes of the resource the span was exported under, flattened like {@link OtlpExportedSpan.attributes}:
	 * `service.name`, `service.version` and whatever else the exporter's resource carried. `{}` when it carried none.
	 */
	readonly resource: OtlpAttributes;
	/** The span's kind, `internal` unless the program started it with another. */
	readonly kind: OtlpSpanKind;
	/** When the span started, in nanoseconds since the Unix epoch, `0n` when the payload carried no readable time. */
	readonly startTimeUnixNano: bigint;
	/** When the span ended, in nanoseconds since the Unix epoch, `0n` when the payload carried no readable time. */
	readonly endTimeUnixNano: bigint;
	/**
	 * The span's object exactly as the decoded payload carried it, for a field this shape does not read: `traceId`,
	 * `traceState`, `links`, `flags`, or an attribute value in its OTLP `AnyValue` form.
	 */
	readonly raw: OtlpRawSpan;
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

const attributeValue = (value: OtlpAnyValue): unknown =>
	value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue ?? value;

const flatten = (attributes: ReadonlyArray<OtlpKeyValue> | undefined): OtlpAttributes =>
	Object.fromEntries((attributes ?? []).map((kv) => [kv.key, attributeValue(kv.value)]));

/**
 * One OTLP JSON request as a collector kept it. Imported from `@effected/plugin/testing`.
 *
 * @public
 */
export interface OtlpRequest {
	/**
	 * The URL the request was sent to, as received: on `OtlpCollector` the request target, a path plus any query string
	 * (`/v1/traces`; an OTLP exporter sends no query); on `OtlpCapture` the full URL the exporter called.
	 */
	readonly url: string;
	/** The path alone, with no query string, host or scheme: `/v1/traces` or `/v1/logs`. Filter on this. */
	readonly path: string;
	/** The body, decoded as JSON. */
	readonly body: unknown;
}

const KINDS: ReadonlyArray<OtlpSpanKind> = ["unspecified", "internal", "server", "client", "producer", "consumer"];

const kindOf = (kind: unknown): OtlpSpanKind => (typeof kind === "number" ? KINDS[kind] : undefined) ?? "unspecified";

/** A `*UnixNano` field (a decimal string, or a number from a lenient exporter) as a bigint, `0n` when unreadable. */
const nanos = (value: unknown): bigint => {
	if (typeof value !== "string" && typeof value !== "number") return 0n;
	try {
		return BigInt(value);
	} catch {
		return 0n;
	}
};

/** The path of a request target or an absolute URL, with no query string. */
export const pathOf = (url: string): string => new URL(url, "http://collector.invalid").pathname;

/** Every span in the requests posted to a `/v1/traces` URL, in export order, flattened. */
export const exportedSpans = (requests: ReadonlyArray<OtlpRequest>): ReadonlyArray<OtlpExportedSpan> =>
	requests
		.filter((request) => request.path.endsWith("/v1/traces"))
		.flatMap((request) =>
			// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
			((request.body as any)?.resourceSpans ?? []).flatMap((resource: any) => {
				const resourceAttributes = flatten(resource.resource?.attributes);
				// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
				return (resource.scopeSpans ?? []).flatMap((scope: any) =>
					// biome-ignore lint/suspicious/noExplicitAny: the OTLP JSON payload, read structurally
					(scope.spans ?? []).map((span: any) => ({
						name: span.name,
						spanId: span.spanId,
						resource: resourceAttributes,
						kind: kindOf(span.kind),
						startTimeUnixNano: nanos(span.startTimeUnixNano),
						endTimeUnixNano: nanos(span.endTimeUnixNano),
						raw: span,
						parentSpanId: span.parentSpanId === "" ? undefined : span.parentSpanId,
						status: { code: span.status?.code ?? 0, message: span.status?.message },
						attributes: flatten(span.attributes),
						events: (span.events ?? []).map((event: { name: string; attributes?: ReadonlyArray<OtlpKeyValue> }) => ({
							name: event.name,
							attributes: flatten(event.attributes),
						})),
					})),
				);
			}),
		);

/** Every log record in the requests posted to a `/v1/logs` URL, in export order, flattened. */
export const exportedLogs = (requests: ReadonlyArray<OtlpRequest>): ReadonlyArray<OtlpExportedLog> =>
	requests
		.filter((request) => request.path.endsWith("/v1/logs"))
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
					this.requests.push({ url: request.url, path: pathOf(request.url), body: JSON.parse(text) });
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
