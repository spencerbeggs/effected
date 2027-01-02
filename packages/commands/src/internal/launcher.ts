// The argv of the three package managers: the prefixes `LocalExec` hands out, and the table it parses them back with.

import * as Schema from "effect/Schema";

/**
 * The package managers whose project-local exec argv this package knows.
 *
 * @remarks
 * Structurally identical to `@effected/workspaces`' `PackageManagerName` and
 * assigns freely to and from it — deliberately **not** an import, because an
 * edge to `@effected/workspaces` would raise this package's tier; its one
 * `@effected` dependency, `@effected/source`, depends on nothing. The names are a three-value literal; the
 * *detection* of which one owns a directory is what
 * `@effected/workspaces` contributes, through {@link LocalExec.LocalExec}.
 *
 * @public
 */
export const Launcher = Schema.Literals(["npm", "pnpm", "bun"]);

/**
 * The decoded type of {@link (Launcher:variable)}.
 *
 * @public
 */
export type Launcher = typeof Launcher.Type;

/**
 * The per-launcher argv prefix record: exec, dlx and script-runner.
 *
 * @remarks
 * The return type of {@link LocalExec.prefixes} — exported so a consumer can
 * hold or pass the whole record without re-deriving its shape.
 *
 * @public
 */
export interface LauncherPrefixes {
	/** argv prefix that runs a project-local binary, e.g. `["pnpm", "exec"]`. */
	readonly prefix: ReadonlyArray<string>;
	/** argv prefix that fetch-and-runs a package binary, e.g. `["pnpm", "dlx"]`. */
	readonly dlxPrefix: ReadonlyArray<string>;
	/** argv prefix that runs a `package.json` script, e.g. `["pnpm", "run"]`. */
	readonly scriptPrefix: ReadonlyArray<string>;
}

/** The argv prefixes for each launcher. The one place this knowledge lives. */
export const PREFIXES: Readonly<Record<Launcher, LauncherPrefixes>> = {
	// `--no` refuses to silently install a missing binary; the `--` stops npx
	// from claiming the tool's own flags. `npm run` needs its own `--` for the
	// same reason: npm silently CLAIMS flag arguments after the script name
	// (probed live at npm 11: `npm run args --flag` delivers nothing to the
	// script; `npm run -- args --flag` delivers `--flag`). The other two
	// managers forward post-script arguments without it.
	npm: { prefix: ["npx", "--no", "--"], dlxPrefix: ["npx"], scriptPrefix: ["npm", "run", "--"] },
	pnpm: { prefix: ["pnpm", "exec"], dlxPrefix: ["pnpm", "dlx"], scriptPrefix: ["pnpm", "run"] },
	// `--no-install` is bun's equivalent of npm's `--no`.
	bun: { prefix: ["bun", "x", "--no-install"], dlxPrefix: ["bun", "x"], scriptPrefix: ["bun", "run"] },
};

/**
 * Which of a launcher's three prefixes an invocation used: `prefix` (`"exec"`),
 * `dlxPrefix` (`"dlx"`) or `scriptPrefix` (`"script"`).
 *
 * @public
 */
export const ExecKind = Schema.Literals(["exec", "dlx", "script"]);

/**
 * The decoded type of {@link (ExecKind:variable)}.
 *
 * @public
 */
export type ExecKind = typeof ExecKind.Type;

/**
 * Spellings `LocalExec.parse` recognizes but `LocalExec.prefixes` never emits:
 * the real alternative forms of the same three launches. Recognition only —
 * the canonical table above stays the one thing `prefixes` hands out.
 */
const ALIASES: ReadonlyArray<readonly [Launcher, ExecKind, ReadonlyArray<string>]> = [
	["npm", "exec", ["npm", "exec", "--no", "--"]],
	["npm", "exec", ["npx", "--no-install"]],
	["npm", "exec", ["npx", "--no"]],
	["npm", "dlx", ["npm", "exec", "--"]],
	["npm", "dlx", ["npm", "exec"]],
	["npm", "dlx", ["npm", "x"]],
	["npm", "dlx", ["npx", "--yes"]],
	["npm", "dlx", ["npx", "-y"]],
	["npm", "script", ["npm", "run"]],
	["npm", "script", ["npm", "run-script"]],
	["pnpm", "dlx", ["pnpx"]],
	["bun", "exec", ["bunx", "--no-install"]],
	["bun", "dlx", ["bunx"]],
];

export const KIND_FIELD: Readonly<Record<ExecKind, keyof LauncherPrefixes>> = {
	exec: "prefix",
	dlx: "dlxPrefix",
	script: "scriptPrefix",
};

/** One recognized prefix and what it launches. */
export interface ParseRow {
	readonly launcher: Launcher;
	readonly kind: ExecKind;
	readonly tokens: ReadonlyArray<string>;
}

/**
 * Every recognized prefix, longest first — a longer prefix always wins, which
 * is what tells `npx --no -- tool` (exec) from `npx` (dlx) and
 * `bun x --no-install tool` from `bun x`. Derived from `PREFIXES`, so the
 * parse direction cannot drift from the build direction.
 */
export const PARSE_TABLE: ReadonlyArray<ParseRow> = [
	...Launcher.literals.flatMap((launcher) =>
		ExecKind.literals.map((kind): ParseRow => ({ launcher, kind, tokens: PREFIXES[launcher][KIND_FIELD[kind]] })),
	),
	...ALIASES.map(([launcher, kind, tokens]): ParseRow => ({ launcher, kind, tokens })),
].sort((a, b) => b.tokens.length - a.tokens.length);
