// Ported from minimatch@10.2.5 (https://github.com/isaacs/minimatch)
// Copyright: Isaac Z. Schlueter and Contributors
// License: BlueOak-1.0.0 (https://blueoakcouncil.org/license/1.0.0)
// Port notes: verbatim except the options type now comes from the extracted
// types leaf. Takes minimatch 11.0.8's leading `@(!)` rule, counted in a loop
// where upstream recurses once per prefix, and 11.0.21's bracket escapes.

import type { EngineOptions } from "./types.js";

/**
 * Un-escape a string that has been escaped with `escape`.
 *
 * If the `windowsPathsNoEscape` option is used, then square-bracket escapes
 * are removed, but not backslash escapes. For example, it will turn the
 * string `'[*]'` into `*`, but it will not turn `'\\*'` into `'*'`, because
 * `\` is a path separator in `windowsPathsNoEscape` mode.
 *
 * When `windowsPathsNoEscape` is not set, then both square-bracket escapes
 * and backslash escapes are removed.
 *
 * Slashes (and backslashes in `windowsPathsNoEscape` mode) cannot be escaped
 * or unescaped.
 *
 * When `magicalBraces` is not set, escapes of braces (`{` and `}`) will not
 * be unescaped.
 */
const unescapePattern = (
	s: string,
	{
		windowsPathsNoEscape = false,
		magicalBraces = true,
	}: Pick<EngineOptions, "windowsPathsNoEscape" | "magicalBraces"> = {},
): string => {
	// escape() writes a leading '!' as '@(!)' in windowsPathsNoEscape mode. Upstream recurses once per prefix, which
	// a long run of them overflows the stack with; counting them first gives the same string.
	if (windowsPathsNoEscape) {
		let prefixes = 0;
		while (s.startsWith("@(!)", prefixes * 4)) prefixes++;
		if (prefixes > 0) return "!".repeat(prefixes) + unescapeBody(s.slice(prefixes * 4), true, magicalBraces);
	}
	return unescapeBody(s, windowsPathsNoEscape, magicalBraces);
};

// A backslash escape is matched and kept while finding bracket escapes, so the
// character before a bracket, which may close the previous escape, is not
// consumed (minimatch 11.0.10); the u flag takes an astral character whole
// (11.0.21).
const unescapeBody = (s: string, windowsPathsNoEscape: boolean, magicalBraces: boolean): string => {
	if (magicalBraces) {
		return windowsPathsNoEscape
			? s.replace(/\[([^/\\])\]/gu, "$1")
			: s
					.replace(/\\.|\[([^/\\])\]/gu, (match: string, value: string | undefined) => value ?? match)
					.replace(/\\([^/])/g, "$1");
	}
	return windowsPathsNoEscape
		? s.replace(/\[([^/\\{}])\]/gu, "$1")
		: s
				.replace(/\\.|\[([^/\\{}])\]/gu, (match: string, value: string | undefined) => value ?? match)
				.replace(/\\([^/{}])/g, "$1");
};

// Exported under the upstream name; the internal binding avoids shadowing the
// deprecated global unescape().
export { unescapePattern as unescape };
