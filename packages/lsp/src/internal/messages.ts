import { LspFrameError } from "../LspFrame.js";
import type { LspMessage } from "../LspMessage.js";
import { LspTestFailure } from "../LspTestFailure.js";

/** How much text a failure message echoes. */
const ECHO = 2000;

/**
 * Cut `text` to the echo limit, marking the cut.
 *
 * @internal
 */
export const truncate = (text: string): string => (text.length <= ECHO ? text : `${text.slice(0, ECHO)}…`);

/**
 * A JSON object whose `jsonrpc` is `"2.0"`; a reader tells the three kinds
 * apart by their fields.
 *
 * @internal
 */
export const isLspMessage = (value: unknown): value is LspMessage =>
	typeof value === "object" &&
	value !== null &&
	!Array.isArray(value) &&
	(value as { readonly jsonrpc?: unknown }).jsonrpc === "2.0";

/**
 * The `NotJsonRpc` failure for a well-framed body that is no JSON-RPC 2.0 message. The body is what the server wrote,
 * so it goes on `stdout`, never in the message.
 *
 * @internal
 */
export const notJsonRpc = (message: unknown): LspTestFailure =>
	LspTestFailure.make({
		reason: "NotJsonRpc",
		message: "the server sent a frame that is not a JSON-RPC 2.0 message",
		stdout: JSON.stringify(message) ?? String(message),
	});

/**
 * What `error` says without its excerpt: the excerpt is the server's own stdout, which a failure keeps on its `stdout`
 * field rather than in its message.
 *
 * @internal
 */
export const frameDetail = (error: LspFrameError): string =>
	error.excerpt === undefined ? error.message : LspFrameError.make({ code: error.code, offset: error.offset }).message;

/**
 * `{ stdout: excerpt }` when `error` carries an excerpt, `{}` otherwise: a conditional spread for an
 * `LspTestFailure`'s optional `stdout`.
 *
 * @internal
 */
export const frameOutput = (error: LspFrameError): { readonly stdout?: string } =>
	error.excerpt === undefined ? {} : { stdout: error.excerpt };

/**
 * `{ stderr: text }` when the server wrote anything to stderr, `{}` otherwise: a conditional spread for an
 * `LspTestFailure`'s optional `stderr`.
 *
 * @internal
 */
export const stderrOutput = (text: string): { readonly stderr?: string } => (text === "" ? {} : { stderr: text });
