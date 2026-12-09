import { GitCommandError } from "@effected/git";
import { CommandNeutralizer } from "@effected/github-commands";
import type { CheckoutFailure } from "../../Checkout.js";
import { CheckoutAuthError, CheckoutDefaultBranchError } from "../../Checkout.js";

/**
 * A line break: CR, LF, the line and paragraph separators (U+2028, U+2029) and NEL (U+0085), which JavaScript's
 * `\s` leaves out. One character per match, so the split is linear in the text however long a run of whitespace is.
 */
const LINE_BREAK = /[\r\n\u2028\u2029\u0085]/;

/**
 * Every line break, and the whitespace around it, as one space. Splitting and trimming does it in linear time; one
 * pattern for "whitespace, a break, whitespace" backtracks quadratically over a long run that holds no break.
 */
const foldLineBreaks = (text: string): string =>
	text
		.split(LINE_BREAK)
		.map((piece, index, pieces) => {
			const start = index === 0 ? piece : piece.trimStart();
			return index === pieces.length - 1 ? start : start.trimEnd();
		})
		.filter((piece, index, pieces) => piece !== "" || index === 0 || index === pieces.length - 1)
		.join(" ");

/**
 * One line no runner parser reads as a command: every line break, and the whitespace around it, as one space, then
 * neutralized, so neither a leading `::` nor a `##[` anywhere is a workflow command. U+2028, U+2029 and NEL are not
 * command vectors, but they can draw as a break in an annotation, so they fold too. Idempotent, as the neutralizer
 * is, so a logger that neutralizes again adds nothing.
 */
const safeLine = (text: string): string => CommandNeutralizer.text(foldLineBreaks(text).trim());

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
 * other member is built from the checkout's own words and the caller's options, and is returned as it is.
 *
 * @internal
 */
export const scrubFailure = (error: CheckoutFailure, scrub: (text: string) => string): CheckoutFailure => {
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
		});
	}
	if (error instanceof CheckoutDefaultBranchError) {
		return CheckoutDefaultBranchError.make({ ...error, detail: scrub(error.detail) });
	}
	if (error instanceof CheckoutAuthError) {
		return CheckoutAuthError.make({ ...error, detail: scrub(error.detail) });
	}
	return error;
};
