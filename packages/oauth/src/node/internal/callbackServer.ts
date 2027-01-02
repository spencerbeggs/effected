// The HTTP server on 127.0.0.1 that a sign-in's callback comes to: what it binds, sends and leaves behind.
import type { IncomingMessage, Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

const HOST = "127.0.0.1";

/** How long a page still being sent may hold up the close, in milliseconds of native time. */
export const LastPageMillis = Context.Reference<number>("@effected/oauth/internal/LastPageMillis", {
	defaultValue: () => 1_000,
});

/** What a request is answered with. */
export interface Answer {
	readonly status: 200 | 400 | 404 | 405;
	readonly page: string;
}

const HEADERS = {
	"content-type": "text/html; charset=utf-8",
	"cache-control": "no-store",
	// The address of the page holds the code.
	"referrer-policy": "no-referrer",
	"content-security-policy":
		"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	"x-content-type-options": "nosniff",
	connection: "close",
};

interface Listening {
	readonly server: Server;
	readonly port: number;
	readonly open: ReadonlySet<Socket>;
	readonly answering: ReadonlySet<Socket>;
}

const start = (port: number, answer: (request: IncomingMessage) => Answer): Effect.Effect<Listening, unknown> =>
	Effect.callback((resume) => {
		const open = new Set<Socket>();
		const answering = new Set<Socket>();
		const server = createServer((request, response) => {
			answering.add(request.socket);
			const { status, page } = answer(request);
			response.writeHead(status, {
				...HEADERS,
				"content-length": Buffer.byteLength(page),
				...(status === 405 ? { allow: "GET" } : {}),
			});
			// `end` waits for the page to be written: Node's own `close` ends a connection whose response has ended,
			// whether or not its bytes have left.
			response.write(page, () => response.end());
		});
		server.on("connection", (socket) => {
			open.add(socket);
			socket.on("close", () => {
				open.delete(socket);
				answering.delete(socket);
			});
		});
		// It stays for the life of the server, where an error (too many open files) concerns one connection.
		server.on("error", (cause) => resume(Effect.fail(cause)));
		server.listen({ host: HOST, port }, () =>
			resume(Effect.sync(() => ({ server, port: (server.address() as AddressInfo).port, open, answering }))),
		);
	});

/**
 * Stops listening at once and ends every connection, but for those being answered: they end themselves when their page
 * is out, or are ended when it takes too long.
 */
const stop = ({ server, open, answering }: Listening, lastPageMillis: number): Effect.Effect<void> =>
	Effect.callback((resume) => {
		const limit = setTimeout(() => {
			for (const socket of open) socket.destroy();
		}, lastPageMillis);
		server.close(() => {
			clearTimeout(limit);
			resume(Effect.void);
		});
		for (const socket of open) if (!answering.has(socket)) socket.destroy();
	});

/** Listens on `port` of 127.0.0.1, or on a free one for 0, until the scope closes. Answers the port. */
export const serve = Effect.fnUntraced(function* (port: number, answer: (request: IncomingMessage) => Answer) {
	const lastPageMillis = yield* LastPageMillis;
	const listening = yield* Effect.acquireRelease(start(port, answer), (started) => stop(started, lastPageMillis));
	return listening.port;
});
