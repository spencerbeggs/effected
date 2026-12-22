import { CurrentRuntimeEnv } from "@effected/env";
import { UntrustedText } from "@effected/kit";
import type { Fiber } from "effect";
import { Context, Option } from "effect";
import { sanitize } from "../Fmt.js";

/**
 * Marks a log line the kit has already rendered, so the logger does not strip the escapes the kit painted into it.
 *
 * @remarks
 * The failure report renders a document for the audience (painted for a person) and writes each line through the
 * logger. That text is not consumer-supplied any more: its consumer text was sanitised when the document was built. A
 * `Reference` rather than a log annotation, so it never appears in a diagnostics record.
 *
 * @internal
 */
export const TrustedLine = Context.Reference<boolean>("@effected/cli-kit/TrustedLine", { defaultValue: () => false });

/**
 * Whether the logging fiber runs under GitHub Actions: `CurrentRuntimeEnv`, read from the fiber's own context (a
 * `Logger` callback is synchronous and cannot `yield*`), says so. Absent, no.
 *
 * @internal
 */
export const underActionsIn = (fiber: Fiber.Fiber<unknown, unknown>): boolean => {
	const runtime = Context.getOption(fiber.context, CurrentRuntimeEnv);
	return Option.contains(
		Option.flatMap(runtime, (env) => env.ci),
		"github-actions",
	);
};

/**
 * The string parts of a log message, sanitised: what a custom `render` receives, so it paints over clean input.
 *
 * @internal
 */
export const sanitizeParts = (message: unknown): unknown => {
	if (typeof message === "string") return sanitize(message);
	if (Array.isArray(message)) return message.map((part) => (typeof part === "string" ? sanitize(part) : part));
	return message;
};

/**
 * Neutralize the `##[` the runner's legacy parser finds anywhere in a line, inside an NDJSON record, as the JSON escape
 * `#\u0023[`: it decodes to the identical text, so the record loses nothing. A `##[` can only sit in a string there.
 *
 * @internal
 */
export const neutralizeJson = (line: string): string => line.replaceAll("##[", "#\\u0023[");

/** Every character that is not printable ASCII or the line feed of an indented document. */
const NOT_PLAIN = /[^\n -~]/gu;

/**
 * Whether a reader cannot see a character or it moves what a reader sees, wherever it stands: `@effected/kit`'s
 * classes. The joiners and selectors are included even where they do their work, since an escape loses nothing.
 */
const isHidden = (codePoint: number): boolean =>
	UntrustedText.isControl(codePoint) ||
	UntrustedText.isLineBreak(codePoint) ||
	UntrustedText.isJoiner(codePoint) ||
	UntrustedText.isPresentationSelector(codePoint) ||
	UntrustedText.isBlankFiller(codePoint) ||
	UntrustedText.isInvisible(codePoint);

/** One UTF-16 code unit as a JSON escape, in the lower-case hexadecimal `JSON.stringify` writes. */
const jsonEscape = (unit: number): string => `\\u${unit.toString(16).padStart(4, "0")}`;

/**
 * Write every invisible or reordering character of a serialized JSON document as `\uXXXX`, one outside the BMP as its
 * surrogate pair, so the document decodes to the identical value. Such a character can only sit in a string or a key
 * there, and never right after an unfinished escape, so replacing it where it stands is always valid JSON.
 *
 * @internal
 */
export const escapeInvisibleJson = (json: string): string =>
	json.replace(NOT_PLAIN, (char) => {
		if (!isHidden(char.codePointAt(0) as number)) return char;
		const high = jsonEscape(char.charCodeAt(0));
		return char.length === 1 ? high : high + jsonEscape(char.charCodeAt(1));
	});
