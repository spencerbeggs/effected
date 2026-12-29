/** A run of `lines` lines that hold no content. */
export const RUNS: ReadonlyArray<readonly [name: string, build: (lines: number) => string]> = [
	["blank lines", (lines) => "\n".repeat(lines)],
	["lines of spaces", (lines) => "  \n".repeat(lines)],
	["comment lines", (lines) => "# c\n".repeat(lines)],
	["both, and CRLF", (lines) => "\n# c\r\n  \n    # d\n".repeat(Math.ceil(lines / 4))],
];

/** Every place in a document where such a run may stand, with a value beside it. */
export const PLACES: ReadonlyArray<readonly [name: string, put: (run: string) => string]> = [
	["before a mapping", (run) => `${run}a: 1\n`],
	["between two keys", (run) => `a: 1\n${run}b: 2\n`],
	["after a mapping", (run) => `a: 1\n${run}`],
	["between two items", (run) => `- 1\n${run}- 2\n`],
	["after a list", (run) => `- 1\n${run}`],
	["below a dash", (run) => `-\n${run}  a: 1\n${run}  b: 2\n`],
	["below a key", (run) => `a:\n${run}  b: 1\n${run}  c: 2\n`],
	["below a key, before a list at its column", (run) => `a:\n${run}- 1\n${run}b: 2\n`],
	["in a mapping in a list", (run) => `a:\n  - b: 1\n${run}    c: 2\n${run}  - d: 3\n`],
	["in a list in a list", (run) => `- - 1\n${run}  - 2\n${run}- 3\n`],
	["around an explicit key", (run) => `? a\n${run}: 1\n${run}? b\n${run}`],
	["below an explicit key and its value", (run) => `?\n${run}  a\n:\n${run}  - 1\n`],
	["below an anchor and a tag", (run) => `a: &x\n${run}  b: 1\nc: !!map\n${run}  d: 2\n`],
	["in a flow collection", (run) => `[1,\n${run} 2, {b:\n${run} 3}\n${run} ]\n`],
	["before a scalar", (run) => `${run}a\n`],
	["after a scalar", (run) => `a\n${run}`],
	["after a block scalar", (run) => `a: |\n  t\n${run}b: 1\n`],
	["with nothing beside it", (run) => run],
	["around the document markers", (run) => `${run}---\n${run}a: 1\n${run}...\n${run}`],
];
