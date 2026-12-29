import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as Schema from "effect/Schema";
import { CAUSE_DEPTH, read, tail } from "./internal/outputText.js";
import { BuildReport } from "./report/schema.js";

/**
 * The part of a build a {@link BundlerError} failed in.
 *
 * @public
 */
export const BundlerPhase = Schema.Literals(["validate", "js", "dts", "meta", "exe", "manifest"]);

/**
 * The decoded type of {@link (BundlerPhase:variable)}.
 *
 * @public
 */
export type BundlerPhase = typeof BundlerPhase.Type;

/**
 * A build ended before it finished.
 *
 * @remarks
 * `report` is the collector's snapshot at the moment of failure, so a caller can still render the diagnostics
 * the build gathered. `dist/prod/issues.json` was written with `buildOk: false` before this failure was raised,
 * unless writing it failed too.
 *
 * `message` never quotes what a child process printed. Manifest resolution runs a config dependency's hook replay, a
 * subprocess, and its failure (a `CatalogAssemblyError` from `@effected/npm`, or a command error) carries the child's
 * output on its cause; the message is read along the cause chain only as far as that failure's own message, which
 * names it without the output. The output stays on `cause`, and {@link BundlerError.messageWithOutput} renders its tail
 * for a caller that wants it in its own log.
 *
 * @public
 */
export class BundlerError extends Schema.TaggedError<BundlerError>()("BundlerError", {
	/** The part of the build that failed. */
	phase: BundlerPhase,
	/** What went wrong, read from the thrown value and its cause chain, never what a child process printed. */
	message: Schema.String,
	/** The thrown value, carried structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
	/** Everything the build recorded before it failed. */
	report: BuildReport,
}) {
	/**
	 * The `message` followed by the tail of the output the message withholds, for a caller that writes the failure to
	 * its own log; the `message` alone when it withholds nothing.
	 *
	 * @remarks
	 * The output is read from the first failure along the cause chain that renders its own (a `CatalogAssemblyError`'s
	 * or a command error's `messageWithOutput()`), else from every message along the chain. It is cut to its last 2000
	 * characters with the cut counted (`...[N chars truncated from head]...`), as `@effected/commands`' errors render
	 * theirs. It may be what a child printed, so it belongs only where the caller chose to put it.
	 */
	messageWithOutput(): string {
		let node: unknown = this.cause;
		for (let depth = 0; depth < CAUSE_DEPTH && node !== undefined && node !== null; depth++) {
			const render = read(node, "messageWithOutput");
			const own = read(node, "message");
			if (typeof render === "function" && typeof own === "string") {
				let text: unknown;
				try {
					text = render.call(node);
				} catch {
					text = undefined;
				}
				// Its own renderer already tails the output after its own message.
				if (typeof text === "string" && text.startsWith(own)) return `${this.message}${text.slice(own.length)}`;
			}
			node = read(node, "cause");
		}
		const full = CauseMessage.fromUnknown(this.cause);
		return full === undefined || this.message.includes(full) ? this.message : `${this.message}:\n${tail(full)}`;
	}
}
