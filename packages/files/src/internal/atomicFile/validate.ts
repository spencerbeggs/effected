// The options every `AtomicFile` entry point refuses as a defect.

import * as Effect from "effect/Effect";

/** The options every entry point rejects as a defect. */
export const validate = (method: string, confineTo: unknown, given: unknown): Effect.Effect<void> => {
	if (given !== undefined && given !== "follow" && given !== "replace") {
		return Effect.die(new Error(`${method}: links must be "follow" or "replace", received ${JSON.stringify(given)}`));
	}
	if (confineTo !== undefined && given === "follow") {
		return Effect.die(new Error(`${method}: links "follow" cannot be combined with confineTo`));
	}
	if (confineTo !== undefined && typeof confineTo !== "string") {
		return Effect.die(new Error(`${method}: confineTo must be a string, received ${JSON.stringify(confineTo)}`));
	}
	return Effect.void;
};

/** A `mode` that is not permission bits is a defect. */
export const validateMode = (method: string, mode: unknown): Effect.Effect<void> =>
	mode !== undefined && (typeof mode !== "number" || !Number.isInteger(mode) || mode < 0 || mode > 0o7777)
		? Effect.die(new Error(`${method}: mode must be an integer from 0 to 0o7777, received ${JSON.stringify(mode)}`))
		: Effect.void;

/** The read's options: `links` is `"resolve"` or unset, and `"resolve"` needs a root. */
export const validateRead = (method: string, confineTo: unknown, links: unknown): Effect.Effect<void> => {
	if (links !== undefined && links !== "resolve") {
		return Effect.die(new Error(`${method}: links must be "resolve", received ${JSON.stringify(links)}`));
	}
	if (links === "resolve" && confineTo === undefined) {
		return Effect.die(new Error(`${method}: links "resolve" requires confineTo`));
	}
	return validate(method, confineTo, undefined);
};
