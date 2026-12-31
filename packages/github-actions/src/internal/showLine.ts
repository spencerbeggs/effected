// The one-line, log-safe rendering the `show` statics share (`Checkout.show`,
// `ToolInstaller.show`, `PackageManagerInstaller.show`). It reaches
// `@effected/github-commands` and nothing heavier, so an installer that takes it
// carries no checkout and no git.

import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";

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
 *
 * @internal
 */
export const safeLine = (text: string): string => CommandNeutralizer.text(foldLineBreaks(text).trim());

/** A URL's scheme and `://`: the only subjects whose userinfo and query are removed. */
const URL_SUBJECT = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * A subject as a quoted, visible name: a URL loses its userinfo, query and fragment (where a signed url keeps its
 * credential), and anything else is kept whole. Then `CommandNeutralizer.quote`, so a line break, a `::`, a `##[` or
 * an invisible character in it is spelled as an escape rather than acted on or hidden.
 *
 * @internal
 */
export const quotedSubject = (subject: string): string => {
	if (URL_SUBJECT.test(subject)) {
		try {
			const url = new URL(subject);
			return CommandNeutralizer.quote(`${url.protocol}//${url.host}${url.pathname}`);
		} catch {
			// Not a URL after all: neither part can be told apart, so nothing past the scheme is kept.
			return CommandNeutralizer.quote(`${subject.slice(0, subject.indexOf("://"))}://…`);
		}
	}
	return CommandNeutralizer.quote(subject);
};

/** A value kept as written when it is a plain token (a version, a digest), and quoted otherwise. @internal */
export const token = (value: string): string =>
	/^[A-Za-z0-9._+-]+$/.test(value) ? value : CommandNeutralizer.quote(value);
