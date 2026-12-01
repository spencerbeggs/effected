/**
 * git's URL-scheme grammar (`is_urlschemechar`, `is_url`), shared by the remote parser and the relative
 * submodule URL resolver so the two can never disagree on what a URL is.
 *
 * @internal
 */

/** git's is_urlschemechar: alphanumeric, plus `+`, `-` and `.` after the first character. */
export const isSchemeChar = (char: string, first: boolean): boolean =>
	(char >= "a" && char <= "z") ||
	(char >= "A" && char <= "Z") ||
	(char >= "0" && char <= "9") ||
	(!first && (char === "+" || char === "-" || char === "."));

/** The length of the leading run of scheme characters. */
export const schemeRunLength = (raw: string): number => {
	let index = 0;
	while (index < raw.length && isSchemeChar(raw[index] ?? "", index === 0)) index++;
	return index;
};
