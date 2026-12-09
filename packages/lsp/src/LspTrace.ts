import { Cause, Effect } from "effect";
import { dual } from "effect/Function";
import { Attr } from "./internal/telemetry.js";

/**
 * The `error.type` of a failed handler: the failure's `_tag`, else its class name, else `_OTHER`, never its message.
 * A plain object's class name, `Object`, names no type, so it is `_OTHER` too. A Fail is preferred over a Die.
 * `undefined` for an interrupt alone, so a cancelled request records none.
 */
const errorTypeOf = (cause: Cause.Cause<unknown>): string | undefined => {
	if (Cause.hasInterruptsOnly(cause)) return undefined;
	const error = Cause.squash(cause);
	try {
		if (typeof error !== "object" || error === null) return "_OTHER";
		const tag = (error as { readonly _tag?: unknown })._tag;
		if (typeof tag === "string" && tag !== "") return tag;
		const name = error.constructor?.name;
		return typeof name === "string" && name !== "" && name !== "Object" ? name : "_OTHER";
	} catch {
		return "_OTHER";
	}
};

/** Sets `error.type` on the current span when `cause` is more than an interrupt. */
const annotateFailure = <E>(cause: Cause.Cause<E>): Effect.Effect<void> => {
	const type = errorTypeOf(cause);
	return type === undefined ? Effect.void : Effect.annotateCurrentSpan("error.type", type);
};

/**
 * One span per Language Server request and per notification, for the server's own dispatcher to run each handler
 * under.
 *
 * @remarks
 * The kit owns no message loop, so it cannot open these spans itself: whatever dispatches a decoded message to its
 * handler wraps the handler's effect, once per message, in {@link LspTrace.request} or
 * {@link LspTrace.notification}. Every span the handler opens is then a child of that message's span rather than a
 * root of its own, and a crash guard that flushes on exit has an open span to flush.
 *
 * - The span is named for the kind of message, `effected.lsp.LspTrace.request` or
 *   `effected.lsp.LspTrace.notification`, and the method is its `effected.lsp.method` attribute. Pass the method the
 *   handler is registered for, so the attribute's values stay the server's own bounded set.
 * - Nothing from `params` is recorded, and no request id: a span holds the method alone.
 * - The span is a `server`-kind span at the default level, `Info`. It follows the fiber's current span, as any span
 *   does: run the dispatcher on a fiber that holds no process-long span, and each message is a trace of its own.
 *   `LspStdio.launch` opens no span.
 * - A handler failure or defect ends the span failed, with `error.type` set to the failure's `_tag` (else its class
 *   name, else `_OTHER`), never its message. A cancelled request (`$/cancelRequest`, or the server's scope closing)
 *   interrupts the handler: the span ends interrupted, with no `error.type`.
 *
 * Both are dual: `handler(params).pipe(LspTrace.request(method))` or `LspTrace.request(handler(params), method)`.
 *
 * @example
 * ```ts
 * import { LspTrace } from "@effected/lsp";
 * import { Effect } from "effect";
 *
 * declare const hover: (params: unknown) => Effect.Effect<unknown>;
 * declare const didOpen: (params: unknown) => Effect.Effect<void>;
 *
 * const answerHover = (params: unknown) => hover(params).pipe(LspTrace.request("textDocument/hover"));
 * const onDidOpen = (params: unknown) => didOpen(params).pipe(LspTrace.notification("textDocument/didOpen"));
 * ```
 *
 * @public
 */
export class LspTrace {
	private constructor() {}

	/**
	 * Run a request handler under one `effected.lsp.LspTrace.request` span carrying the method.
	 */
	static readonly request: {
		(method: string): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
		<A, E, R>(self: Effect.Effect<A, E, R>, method: string): Effect.Effect<A, E, R>;
	} = dual(
		2,
		<A, E, R>(self: Effect.Effect<A, E, R>, method: string): Effect.Effect<A, E, R> =>
			self.pipe(
				Effect.onError(annotateFailure),
				Effect.withSpan("effected.lsp.LspTrace.request", { kind: "server", attributes: { [Attr.method]: method } }),
			),
	);

	/**
	 * Run a notification handler under one `effected.lsp.LspTrace.notification` span carrying the method.
	 */
	static readonly notification: {
		(method: string): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
		<A, E, R>(self: Effect.Effect<A, E, R>, method: string): Effect.Effect<A, E, R>;
	} = dual(
		2,
		<A, E, R>(self: Effect.Effect<A, E, R>, method: string): Effect.Effect<A, E, R> =>
			self.pipe(
				Effect.onError(annotateFailure),
				Effect.withSpan("effected.lsp.LspTrace.notification", {
					kind: "server",
					attributes: { [Attr.method]: method },
				}),
			),
	);
}
