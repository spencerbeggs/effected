// Hand-built views shared by the renderer tests, with the numbers the design's mock-ups use.
import { DocumentLineDiff } from "@effected/engine/schema";
import type { Issue, RunView } from "../../src/render/RunView.js";

const TIMESTAMP = "2026-12-03T14:02:11Z";

const cells = (...texts: ReadonlyArray<string>) => texts.map((text) => ({ text }));

/** Sizes and counts, which a column of draws ending at the same place. */
const numbers = (...texts: ReadonlyArray<string>) => texts.map((text) => ({ text, align: "right" as const }));

const packageHeader = { command: "effected package build", subject: "@effected/yaml", timestamp: TIMESTAMP } as const;

const empty = { notices: [], groups: [], blocks: [], issues: [], suppressed: [], diffs: [], hints: [] } as const;

const nodeGroup = {
	id: "node",
	title: "node",
	rows: [
		{ id: "node/js", name: "js", state: "done", ms: 412, cells: numbers("6 files", "61.0 kB", "gzip 18.4 kB") },
		{ id: "node/dts", name: "dts", state: "done", ms: 1900, cells: numbers("6 files", "23.2 kB", "gzip 6.1 kB") },
	],
	total: { files: 12, bytes: 84_200, gzip: 24_500, deltaBytes: 1300 },
} as const;

const metaGroup = {
	id: "meta",
	rows: [{ id: "meta", name: "meta", state: "done", ms: 2300, cells: cells("3 files") }],
} as const;

export const packageClean: RunView = {
	...empty,
	...packageHeader,
	groups: [nodeGroup, metaGroup],
	verdict: { tone: "success", label: "built", wallMs: 4700, counts: "0 errors, 0 warnings" },
};

export const rolldownWarning: Issue = {
	level: "warning",
	source: "rolldown",
	code: "MIXED_EXPORTS",
	file: "src/index.ts",
	text: "Entry module uses named and default exports together",
};

export const fatalApi: Issue = {
	level: "warning",
	source: "api-extractor",
	code: "ae-forgotten-export",
	file: "src/Parser.ts",
	line: 88,
	column: 3,
	text: 'The symbol "Tok" needs to be exported',
	ciFatal: true,
	codeUrl: "https://api-extractor.com/pages/messages/ae-forgotten-export/",
	link: { file: "/repo/packages/yaml/src/Parser.ts", line: 88, col: 3 },
};

export const hyphens: ReadonlyArray<Issue> = Array.from({ length: 9 }, (_, index) => ({
	level: "warning",
	source: "api-extractor",
	code: "tsdoc-param-tag-missing-hyphen",
	file: "src/Lexer.ts",
	line: 10 + index,
	text: "The @param block should be followed by a hyphen",
}));

export const releaseTags: ReadonlyArray<Issue> = Array.from({ length: 4 }, (_, index) => ({
	level: "warning",
	source: "api-extractor",
	code: "ae-missing-release-tag",
	file: "src/Emit.ts",
	line: 1 + index,
	text: "Missing release tag",
}));

export const suppressedIssues: ReadonlyArray<Issue> = Array.from({ length: 5 }, (_, index) => ({
	level: "warning",
	source: "api-extractor",
	code: "ae-internal-missing-underscore",
	file: "src/Internal.ts",
	line: 1 + index,
	text: "Name should start with an underscore",
}));

/** 1 rolldown warning, 14 API warnings of which 1 fails CI, 5 suppressed, and a +1300 byte delta. */
export const packageWarnings: RunView = {
	...empty,
	...packageHeader,
	groups: [nodeGroup, metaGroup],
	blocks: [
		{ title: "config", rows: [cells("formats", "esm"), cells("external", "effect")] },
		{ title: "files", ci: true, rows: [cells("node/pkg/index.js", "61.0 kB")] },
	],
	issues: [rolldownWarning, fatalApi, ...hyphens, ...releaseTags],
	suppressed: suppressedIssues,
	verdict: {
		tone: "warning",
		label: "built",
		wallMs: 4700,
		counts: "0 errors, 15 warnings (1 fails CI), 5 suppressed",
		issuesPath: "dist/prod/issues.json",
	},
};

export const packageFailed: RunView = {
	...empty,
	...packageHeader,
	groups: [
		{
			id: "node",
			title: "node",
			rows: [
				{ id: "node/js", name: "js", state: "done", ms: 412, cells: numbers("6 files", "61.0 kB", "gzip 18.4 kB") },
				{ id: "node/dts", name: "dts", state: "failed", ms: 800, cells: [] },
			],
		},
	],
	issues: [
		{
			level: "error",
			source: "tsdown",
			code: "TS2322",
			file: "src/a.ts",
			line: 3,
			column: 7,
			text: "Type 'string' is not assignable to type 'number'",
		},
		{
			level: "error",
			source: "tsdown",
			code: "TS2304",
			file: "src/b.ts",
			line: 9,
			column: 1,
			text: "Cannot find name 'x'",
		},
	],
	verdict: { tone: "error", label: "failed", wallMs: 1200, counts: "2 errors, 0 warnings" },
};

export const packageCrashedEmpty: RunView = {
	...empty,
	...packageHeader,
	failure: "tsdown exited",
	verdict: { tone: "error", label: "failed", counts: "0 errors, 0 warnings" },
};

const actionHeader = { command: "effected action build", subject: "silk-router-action", timestamp: TIMESTAMP } as const;

const actionGroups = [
	{ id: "validate", rows: [{ id: "validate", name: "validate", state: "done", cells: cells("action.yml") }] },
	{
		id: "action",
		title: "action",
		rows: [
			{
				id: "main",
				name: "main",
				state: "done",
				ms: 310,
				cells: [...cells("dist/main.js"), ...numbers("412.0 kB", "gzip 98.1 kB")],
			},
			{
				id: "post",
				name: "post",
				state: "done",
				ms: 120,
				cells: [...cells("dist/post.js"), ...numbers("88.3 kB", "gzip 21.0 kB")],
			},
		],
		total: { bytes: 500_300, gzip: 119_100, deltaBytes: -2000 },
	},
] as const;

export const actionClean: RunView = {
	...empty,
	...actionHeader,
	groups: [
		...actionGroups,
		{ id: "persist", rows: [{ id: "persist", name: "persist", state: "done", cells: cells(".github/actions/local") }] },
	],
	verdict: { tone: "success", label: "built 2 entries", wallMs: 525, counts: "0 errors, 0 warnings" },
};

export const actionCheckDrift: RunView = {
	...empty,
	...actionHeader,
	groups: actionGroups,
	check: {
		drift: [
			{ target: "dist", kind: "changed", path: "main.js" },
			{ target: "persisted", kind: "changed", path: "main.js" },
			{ target: "persisted", kind: "missing", path: "workers/resolve.js" },
		],
	},
	hints: ["rebuild and commit: effected action build"],
	verdict: { tone: "error", label: "check failed", wallMs: 525, counts: "3 files differ from the committed build" },
};

const diffOf = (removed: string, added: string) =>
	DocumentLineDiff.make({
		hunks: [
			{
				oldStart: 4,
				oldLines: 2,
				newStart: 4,
				newLines: 2,
				lines: [
					{ kind: "context", text: '\t"type": "object",' },
					{ kind: "remove", text: removed },
					{ kind: "add", text: added },
				],
			},
		],
		unified: "",
	});

export const schemaChanges: RunView = {
	...empty,
	command: "effected schema build",
	subject: "schemastore.config.ts",
	timestamp: TIMESTAMP,
	groups: [
		{
			id: "schemas",
			title: "schemas",
			list: { skippedNoun: "unchanged" },
			rows: [
				{ id: "effected-toml", name: "effected-toml", state: "done", cells: cells("1.3.0", "contract", "written") },
				{ id: "action-config", name: "action-config", state: "done", cells: cells("2.0.1", "annotations", "written") },
				{ id: "okfit-config", name: "okfit-config", state: "unchanged", cells: cells("0.4.0", "none", "unchanged") },
			],
		},
	],
	diffs: [
		{
			path: "schemas/effected-toml-1.3.0.json",
			diff: diffOf('"additionalProperties": true', '"additionalProperties": false'),
		},
		{ path: "schemas/action-config.json", diff: diffOf('"description": "old"', '"description": "new"') },
	],
	verdict: { tone: "success", label: "built 3 schemas", wallMs: 210, counts: "2 written, 1 unchanged, 0 drift" },
};

export const schemaDrift: RunView = {
	...empty,
	command: "effected schema check",
	subject: "schemastore.config.ts",
	timestamp: TIMESTAMP,
	groups: [
		{
			id: "schemas",
			title: "schemas",
			list: { skippedNoun: "unchanged" },
			rows: [
				{
					id: "effected-toml",
					name: "effected-toml",
					state: "failed",
					cells: cells("1.3.0", "contract", "drift"),
					reason: "a contract change needs a version bump",
				},
				{ id: "action-config", name: "action-config", state: "pending", cells: cells("2.0.1", "annotations", "held") },
				{ id: "okfit-config", name: "okfit-config", state: "unchanged", cells: cells("0.4.0", "none", "unchanged") },
			],
		},
	],
	issues: [
		{
			level: "error",
			source: "schema",
			code: "contract-drift",
			file: "schemas/effected-toml-1.3.0.json",
			text: "effected-toml 1.3.0 changed its contract",
		},
	],
	hints: ["bump the version, or pass --allow=contract"],
	verdict: { tone: "error", label: "drift", wallMs: 210, counts: "1 drift, 1 held" },
};

/** A diagnostic that tries to repaint the terminal, start a workflow command and break its line. */
export const hostile: RunView = {
	...empty,
	...packageHeader,
	subject: "@scope/\u001b[31mred",
	notices: ["::warning::a notice that is data"],
	issues: [{ level: "error", source: "tsdown", file: "a`b.ts", text: "\u001b[2J::error::x|y\r\nz" }],
	verdict: { tone: "error", label: "failed", counts: "1 error, 0 warnings" },
};
