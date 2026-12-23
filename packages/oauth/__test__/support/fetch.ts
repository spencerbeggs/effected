// An HttpClient over a scripted `fetch`: what was sent is recorded as the web `Request` the transport would have made.
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";

export interface Sent {
	readonly url: string;
	readonly method: string;
	readonly headers: Headers;
	readonly form: Readonly<Record<string, string>>;
	readonly redirect: RequestInit["redirect"];
	/** Aborted when the request was ended. */
	readonly signal: AbortSignal | undefined;
}

/** Each request is answered by `answer`; a thrown answer is a request that got none. */
export const fakeFetch = (answer: (sent: Sent) => Response | Promise<Response>) => {
	const sent: Array<Sent> = [];
	const fetch: typeof globalThis.fetch = async (input, init) => {
		const request = new Request(input, init);
		const record: Sent = {
			url: request.url,
			method: request.method,
			headers: request.headers,
			form: Object.fromEntries(new URLSearchParams(await request.text())),
			redirect: init?.redirect,
			signal: init?.signal ?? undefined,
		};
		sent.push(record);
		return answer(record);
	};
	const layer = FetchHttpClient.layer.pipe(Layer.provideMerge(Layer.succeed(FetchHttpClient.Fetch, fetch)));
	return { sent, layer };
};

export const json = (body: unknown, status = 200): Response =>
	new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A promise the test settles, to hold an answer back or to hear that a request arrived. */
export const gate = <A = void>() => {
	let open: (value: A) => void = () => {};
	const promise = new Promise<A>((resolve) => {
		open = resolve;
	});
	return { open, opened: Effect.promise(() => promise), promise };
};

/** An answer that never comes. */
export const never = (): Promise<Response> => new Promise(() => {});
