// markdownlint's line breaks: the pattern it splits a file's lines on. The line
// ending it writes when it fixes a file is `LineEnding.detect` from
// `@effected/source`, whose rule is markdownlint's (the most common break, LF
// winning a tie, then CRLF), save that a source with none takes `\n` where
// markdownlint takes the platform's.

/**
 * markdownlint's line break, `\r\n?|\n`: a `\r\n`, a bare `\r` or a `\n`,
 * the split `PositionMapping`'s line index makes too. Global, for `matchAll`
 * and `replace`; `split` and `search` ignore the flag. Never `test` or `exec`
 * with it: they would carry `lastIndex` between calls.
 * @internal
 */
export const LINE_BREAK = /\r\n?|\n/g;
