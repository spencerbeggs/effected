// What a request's method and body become on the wire, and why one may not be
// sent. The live transport sends what `wireRequest` answers; the shipped
// doubles run the same function and keep only the refusal, so a double refuses
// exactly the input the live client cannot send.

import { HttpMethod } from "effect/http";
import * as Result from "effect/Result";
import type * as Schema from "effect/Schema";
import type { EndpointRequest } from "./endpoint.js";
import { isPlainObject } from "./endpoint.js";

/** A method and a body ready to send, or the reason the request is refused. @internal */
export type WireRequest =
	| { readonly _tag: "Ready"; readonly method: HttpMethod.HttpMethod; readonly body: string | Uint8Array | undefined }
	| { readonly _tag: "Refused"; readonly reason: string };

/** The request body as text or bytes: a plain object or array as JSON, text and bytes as they are. */
const serializeBody = (body: unknown): string | Uint8Array | undefined => {
	if (body === undefined) return undefined;
	if (isPlainObject(body) || Array.isArray(body)) return JSON.stringify(body);
	if (typeof body === "string") return body;
	if (body instanceof Uint8Array) return body;
	if (body instanceof ArrayBuffer) return new Uint8Array(body);
	if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
	throw new TypeError(`unsupported request body (${Object.prototype.toString.call(body)})`);
};

/** The method and body of `request` as they are sent, or why they are not. @internal */
export const wireRequest = (request: Pick<EndpointRequest, "method" | "body">): WireRequest => {
	let body: string | Uint8Array | undefined;
	try {
		body = serializeBody(request.body);
	} catch (error) {
		return { _tag: "Refused", reason: String((error as Error).message) };
	}
	return HttpMethod.isHttpMethod(request.method)
		? { _tag: "Ready", method: request.method, body }
		: { _tag: "Refused", reason: `unsupported request method ${JSON.stringify(request.method)}` };
};

/** Why `request` is not sent, or `undefined` when it is. @internal */
export const wireRefusal = (request: Pick<EndpointRequest, "method" | "body">): string | undefined => {
	const wire = wireRequest(request);
	return wire._tag === "Refused" ? wire.reason : undefined;
};

/** What a GraphQL call's body is built from: a `GraphQL.Document`'s text and its encoder. */
interface EncodableDocument<V> {
	readonly document: string;
	readonly encodeVariables: (variables: V) => Result.Result<Record<string, unknown>, Schema.SchemaError>;
}

/**
 * The whole body of a GraphQL call, its variables encoded, or why the document's schema refuses them.
 *
 * @remarks
 * The reason is Effect's own message, which names what was expected and where but not the value: it reaches logs, and
 * a variable may be a secret.
 *
 * @internal
 */
export const graphqlBody = <V>(
	document: EncodableDocument<V>,
	variables: V,
): Result.Result<Record<string, unknown>, string> =>
	document.encodeVariables(variables).pipe(
		Result.map((encoded) =>
			Object.keys(encoded).length > 0 ? { query: document.document, variables: encoded } : { query: document.document },
		),
		Result.mapError((error) => `variables did not match their schema: ${error.message.replace(/\s*\n\s*/g, " ")}`),
	);
