import type * as DateTime from "effect/DateTime";
import type * as JsonlEvent from "../JsonlEvent.js";
import type * as Slice from "../Slice.js";

/**
 * The frame fields a slice reads. An envelope satisfies it, and so does a
 * decoded frame.
 */
export interface Framed {
	readonly at: DateTime.Utc;
	readonly event: string;
	readonly scope?: string | undefined;
}

/**
 * A `Slice.Slice` with its registry erased — what the engine works with.
 */
export type AnySlice = Slice.Slice<JsonlEvent.Registry, string>;

/**
 * Whether frame fields satisfy a slice.
 */
export const matchesFrame = (frame: Framed, slice: AnySlice | undefined): boolean => {
	if (slice === undefined) {
		return true;
	}
	if (slice.events !== undefined && !slice.events.includes(frame.event)) {
		return false;
	}
	if (slice.scopes !== undefined && (frame.scope === undefined || !slice.scopes.includes(frame.scope))) {
		return false;
	}
	const millis = frame.at.epochMilliseconds;
	if (slice.from !== undefined && millis < slice.from.epochMilliseconds) {
		return false;
	}
	return slice.to === undefined || millis < slice.to.epochMilliseconds;
};
