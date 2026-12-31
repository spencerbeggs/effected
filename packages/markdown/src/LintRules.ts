/**
 * markdownlint's built-in rules over this package's trees: one export per rule, and `all` of them in one array.
 *
 * Each is an ordinary `LintRule` with markdownlint's own names, description, tags and documentation link. Import
 * the rules by name from this subpath and a bundler keeps only those; `all` keeps every one.
 *
 * @packageDocumentation
 */

// A differential test over markdownlint's own fixture corpus holds each rule finding for finding to the installed
// markdownlint.

import { MD001 } from "./internal/rules/MD001.js";
import { MD003 } from "./internal/rules/MD003.js";
import { MD004 } from "./internal/rules/MD004.js";
import { MD005 } from "./internal/rules/MD005.js";
import { MD007 } from "./internal/rules/MD007.js";
import { MD009 } from "./internal/rules/MD009.js";
import { MD010 } from "./internal/rules/MD010.js";
import { MD011 } from "./internal/rules/MD011.js";
import { MD012 } from "./internal/rules/MD012.js";
import { MD013 } from "./internal/rules/MD013.js";
import { MD014 } from "./internal/rules/MD014.js";
import { MD018 } from "./internal/rules/MD018.js";
import { MD019 } from "./internal/rules/MD019.js";
import { MD020 } from "./internal/rules/MD020.js";
import { MD021 } from "./internal/rules/MD021.js";
import { MD022 } from "./internal/rules/MD022.js";
import { MD023 } from "./internal/rules/MD023.js";
import { MD024 } from "./internal/rules/MD024.js";
import { MD025 } from "./internal/rules/MD025.js";
import { MD026 } from "./internal/rules/MD026.js";
import { MD027 } from "./internal/rules/MD027.js";
import { MD028 } from "./internal/rules/MD028.js";
import { MD029 } from "./internal/rules/MD029.js";
import { MD030 } from "./internal/rules/MD030.js";
import { MD031 } from "./internal/rules/MD031.js";
import { MD032 } from "./internal/rules/MD032.js";
import { MD033 } from "./internal/rules/MD033.js";
import { MD034 } from "./internal/rules/MD034.js";
import { MD035 } from "./internal/rules/MD035.js";
import { MD036 } from "./internal/rules/MD036.js";
import { MD037 } from "./internal/rules/MD037.js";
import { MD038 } from "./internal/rules/MD038.js";
import { MD039 } from "./internal/rules/MD039.js";
import { MD040 } from "./internal/rules/MD040.js";
import { MD041 } from "./internal/rules/MD041.js";
import { MD042 } from "./internal/rules/MD042.js";
import { MD043 } from "./internal/rules/MD043.js";
import { MD044 } from "./internal/rules/MD044.js";
import { MD045 } from "./internal/rules/MD045.js";
import { MD046 } from "./internal/rules/MD046.js";
import { MD047 } from "./internal/rules/MD047.js";
import { MD048 } from "./internal/rules/MD048.js";
import { MD049 } from "./internal/rules/MD049.js";
import { MD050 } from "./internal/rules/MD050.js";
import { MD051 } from "./internal/rules/MD051.js";
import { MD052 } from "./internal/rules/MD052.js";
import { MD053 } from "./internal/rules/MD053.js";
import { MD054 } from "./internal/rules/MD054.js";
import { MD055 } from "./internal/rules/MD055.js";
import { MD056 } from "./internal/rules/MD056.js";
import { MD058 } from "./internal/rules/MD058.js";
import { MD059 } from "./internal/rules/MD059.js";
import { MD060 } from "./internal/rules/MD060.js";
import type * as LintRule from "./LintRule.js";

export { MD001 } from "./internal/rules/MD001.js";
export { MD003 } from "./internal/rules/MD003.js";
export { MD004 } from "./internal/rules/MD004.js";
export { MD005 } from "./internal/rules/MD005.js";
export { MD007 } from "./internal/rules/MD007.js";
export { MD009 } from "./internal/rules/MD009.js";
export { MD010 } from "./internal/rules/MD010.js";
export { MD011 } from "./internal/rules/MD011.js";
export { MD012 } from "./internal/rules/MD012.js";
export { MD013 } from "./internal/rules/MD013.js";
export { MD014 } from "./internal/rules/MD014.js";
export { MD018 } from "./internal/rules/MD018.js";
export { MD019 } from "./internal/rules/MD019.js";
export { MD020 } from "./internal/rules/MD020.js";
export { MD021 } from "./internal/rules/MD021.js";
export { MD022 } from "./internal/rules/MD022.js";
export { MD023 } from "./internal/rules/MD023.js";
export { MD024 } from "./internal/rules/MD024.js";
export { MD025 } from "./internal/rules/MD025.js";
export { MD026 } from "./internal/rules/MD026.js";
export { MD027 } from "./internal/rules/MD027.js";
export { MD028 } from "./internal/rules/MD028.js";
export { MD029 } from "./internal/rules/MD029.js";
export { MD030 } from "./internal/rules/MD030.js";
export { MD031 } from "./internal/rules/MD031.js";
export { MD032 } from "./internal/rules/MD032.js";
export { MD033 } from "./internal/rules/MD033.js";
export { MD034 } from "./internal/rules/MD034.js";
export { MD035 } from "./internal/rules/MD035.js";
export { MD036 } from "./internal/rules/MD036.js";
export { MD037 } from "./internal/rules/MD037.js";
export { MD038 } from "./internal/rules/MD038.js";
export { MD039 } from "./internal/rules/MD039.js";
export { MD040 } from "./internal/rules/MD040.js";
export { MD041 } from "./internal/rules/MD041.js";
export { MD042 } from "./internal/rules/MD042.js";
export { MD043 } from "./internal/rules/MD043.js";
export { MD044 } from "./internal/rules/MD044.js";
export { MD045 } from "./internal/rules/MD045.js";
export { MD046 } from "./internal/rules/MD046.js";
export { MD047 } from "./internal/rules/MD047.js";
export { MD048 } from "./internal/rules/MD048.js";
export { MD049 } from "./internal/rules/MD049.js";
export { MD050 } from "./internal/rules/MD050.js";
export { MD051 } from "./internal/rules/MD051.js";
export { MD052 } from "./internal/rules/MD052.js";
export { MD053 } from "./internal/rules/MD053.js";
export { MD054 } from "./internal/rules/MD054.js";
export { MD055 } from "./internal/rules/MD055.js";
export { MD056 } from "./internal/rules/MD056.js";
export { MD058 } from "./internal/rules/MD058.js";
export { MD059 } from "./internal/rules/MD059.js";
export { MD060 } from "./internal/rules/MD060.js";

/**
 * Every ported markdownlint rule, in markdownlint's own order.
 *
 * @public
 */
export const all: ReadonlyArray<LintRule.LintRule> = [
	MD001,
	MD003,
	MD004,
	MD005,
	MD007,
	MD009,
	MD010,
	MD011,
	MD012,
	MD013,
	MD014,
	MD018,
	MD019,
	MD020,
	MD021,
	MD022,
	MD023,
	MD024,
	MD025,
	MD026,
	MD027,
	MD028,
	MD029,
	MD030,
	MD031,
	MD032,
	MD033,
	MD034,
	MD035,
	MD036,
	MD037,
	MD038,
	MD039,
	MD040,
	MD041,
	MD042,
	MD043,
	MD044,
	MD045,
	MD046,
	MD047,
	MD048,
	MD049,
	MD050,
	MD051,
	MD052,
	MD053,
	MD054,
	MD055,
	MD056,
	MD058,
	MD059,
	MD060,
];

/**
 * The first names of markdownlint's built-in rules that are not ported, in
 * markdownlint's order: currently empty, every built-in rule being ported.
 *
 * @remarks
 * A static list, held to the installed markdownlint by `rules-metadata`'s
 * gate: a markdownlint release that adds a rule fails that gate until the
 * rule is ported or its name added here.
 *
 * @public
 */
export const uncovered: ReadonlyArray<string> = [];
