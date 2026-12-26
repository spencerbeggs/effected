import { GitCommandError } from "@effected/git";
import type { CheckoutFailure } from "../../Checkout.js";
import { CheckoutAuthError, CheckoutDefaultBranchError } from "../../CheckoutError.js";
import { safeLine } from "../showLine.js";

/**
 * One line for a checkout failure that no runner parser reads as a workflow command, with no secret in it.
 *
 * @remarks
 * A `GitCommandError` answers its `display`, which never holds git's stderr, a path or an argument's value; the two
 * other `@effected/git` errors answer a path-free line of their own; every other member answers its `message`, whose
 * git text (a `CheckoutDefaultBranchError`'s `detail`) the checkout scrubbed of its secrets before failing with it.
 * Each is then made one line and neutralized. In a job summary it is still live Markdown.
 *
 * @internal
 */
export const show = (error: CheckoutFailure): string => {
	switch (error._tag) {
		case "GitCommandError":
			return safeLine(error.display);
		case "NotARepositoryError":
			return "the checkout directory is not a git repository";
		case "UnknownRefError":
			return safeLine(`the ref '${error.ref}' did not resolve in the checkout`);
		default:
			return safeLine(error.message);
	}
};

/**
 * A failure with every secret removed from the text git wrote into it, by `scrub`.
 *
 * @remarks
 * Only three members can hold git's text: a `GitCommandError` (its `stderr`, `detail`, `args` and `displayDetail`),
 * a `CheckoutDefaultBranchError` (its `detail`) and a `CheckoutAuthError` (its `detail`, a fixed phrase today). Every
 * other member is built from the checkout's own words and the caller's options, and is returned as it is, as is any
 * value that is none of the three. Each of the three is rebuilt as its own class, so the type the caller held stands:
 * a step scrubs whatever its effect fails with before its red line reads the message.
 *
 * @internal
 */
export const scrubFailure = <E>(error: E, scrub: (text: string) => string): E => {
	// Spread, so a field `@effected/git` adds later survives; an optional key is set only when present, because the
	// constructor refuses an explicit `undefined`.
	if (error instanceof GitCommandError) {
		return GitCommandError.make({
			...error,
			args: error.args.map(scrub),
			stderr: scrub(error.stderr),
			...(error.detail === undefined ? {} : { detail: scrub(error.detail) }),
			...(error.keys === undefined ? {} : { keys: error.keys.map(scrub) }),
			...(error.displayDetail === undefined ? {} : { displayDetail: scrub(error.displayDetail) }),
		}) as E;
	}
	if (error instanceof CheckoutDefaultBranchError) {
		return CheckoutDefaultBranchError.make({ ...error, detail: scrub(error.detail) }) as E;
	}
	if (error instanceof CheckoutAuthError) {
		return CheckoutAuthError.make({ ...error, detail: scrub(error.detail) }) as E;
	}
	return error;
};
