import * as Data from "effect/Data";

/**
 * The child ran and a signal the run did not send ended it. Internal: `classify` maps it to `CommandFailedError` of
 * kind `"signaled"`.
 *
 * @remarks
 * It holds the signal and nothing the child wrote. The captured streams wait in `streams`, keyed by the
 * carrier, where only `classify` reads them, through `signaledOutput`. So a carrier that leaves `Run` unclassified, by a path nobody has thought
 * of, is inert: no inspection, serialization or walk of it reaches the output, and its message says what it is.
 */
export class ChildSignaledError extends Data.TaggedError("ChildSignaledError")<{ readonly signal: string }> {
	override get message(): string {
		return `@effected/commands: a child was ended by ${this.signal}, a signal the run did not send, and the run's failure left it unclassified; the child's output is withheld`;
	}
}

/** The captured streams of each `ChildSignaledError`, by the carrier: nothing reachable from a carrier points here. */
const streams = new WeakMap<ChildSignaledError, { readonly stdout: string; readonly stderr: string }>();

/** A `ChildSignaledError` carrier for `signal`, with the streams kept aside for `classify`. */
export const childSignaled = (signal: string, stdout: string, stderr: string): ChildSignaledError => {
	const carrier = new ChildSignaledError({ signal });
	streams.set(carrier, { stdout, stderr });
	return carrier;
};

/** The captured streams of `carrier`, empty for one {@link childSignaled} did not make. */
export const signaledOutput = (carrier: ChildSignaledError): { readonly stdout: string; readonly stderr: string } =>
	streams.get(carrier) ?? { stdout: "", stderr: "" };
