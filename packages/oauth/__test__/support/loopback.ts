// Clients of the callback server: one request to its end, and a raw connection that a test holds as it likes.
import { request } from "node:http";
import type { Socket } from "node:net";
import { connect } from "node:net";
import { Effect } from "effect";

export interface Answer {
	readonly status: number;
	readonly headers: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>;
	readonly body: string;
}

/** One request on a connection of its own. */
export const ask = (
	url: string,
	options: { readonly method?: string; readonly headers?: Record<string, string>; readonly body?: string } = {},
): Effect.Effect<Answer> =>
	Effect.promise(
		() =>
			new Promise<Answer>((resolve, reject) => {
				const sent = request(
					url,
					{ agent: false, method: options.method ?? "GET", headers: options.headers ?? {} },
					(response) => {
						let body = "";
						response.setEncoding("utf8");
						response.on("data", (chunk: string) => {
							body += chunk;
						});
						response.on("error", reject);
						response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
					},
				);
				sent.on("error", reject);
				sent.end(options.body);
			}),
	);

export interface RawConnection {
	readonly socket: Socket;
	/** Ends when the server has ended the connection, whichever way. */
	readonly closed: Effect.Effect<void>;
}

/** A connection that sends `text` and nothing more, and that only the server ends. */
export const hold = (port: number, text = ""): Effect.Effect<RawConnection> =>
	Effect.promise(
		() =>
			new Promise<RawConnection>((resolve, reject) => {
				const socket = connect({ host: "127.0.0.1", port, allowHalfOpen: true });
				const closed = new Promise<void>((ended) => {
					socket.on("end", ended);
					socket.on("close", () => ended());
				});
				socket.on("error", reject);
				socket.on("connect", () => {
					const ready = () => resolve({ socket, closed: Effect.promise(() => closed) });
					if (text === "") ready();
					else socket.write(text, ready);
				});
			}),
	);
