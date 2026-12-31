/**
 * Which CI shard runs which test file, balanced by measured time.
 *
 * @remarks
 * Vitest's own `--shard` splits the files into equal counts by a hash of their path, and a few dozen files take most
 * of the time, so its shards can differ widely. {@link assignShards} gives each file, slowest first, to the shard
 * with the least time so far. `lib/scripts/test-sequencer.ts` wires it into Vitest.
 *
 * A time only balances: a wrong, missing or stale one costs time and never drops or repeats a test, because every
 * file handed in is given to exactly one shard.
 */
import type { Tier } from "./test-tiers.js";

/**
 * The seconds of each test file that takes 5 or more, rounded, as measured on a GitHub runner on 2026-12-27: the
 * hostile files (the last block) with coverage off, the rest with it on. These are sample-depth times; a full-depth
 * run uses {@link FULL_DEPTH_SECONDS}. Repo-relative; `__test__/test-shards.test.ts` fails when one no longer exists.
 * A file under the cut-off counts for {@link DEFAULT_SECONDS}.
 */
export const FILE_SECONDS: Readonly<Record<string, number>> = {
	"packages/walker/__test__/ConfineByRegion.property.test.ts": 37,
	"packages/markdown/__test__/lint/rules/MD054.parity.test.ts": 32,
	"__test__/span-index.test.ts": 30,
	"packages/cli/__test__/e2e/action-build.e2e.test.ts": 20,
	"packages/shell/__test__/ShellScript.test.ts": 18,
	"packages/bundler/__test__/e2e/package-control-bytes.e2e.test.ts": 18,
	"packages/markdown/__test__/lint/multi-rule-fixes.parity.test.ts": 18,
	"packages/mcp-kit/__test__/McpGuard.test.ts": 17,
	"packages/pnpm/__test__/workspaceMoves.property.test.ts": 17,
	"packages/bundler/__test__/e2e/copy-assets.e2e.test.ts": 16,
	"packages/markdown/__test__/lint/rules/MD032.parity.test.ts": 15,
	"packages/bundler/__test__/e2e/next-version-marker.e2e.test.ts": 15,
	"__test__/invisible-character-tables.test.ts": 14,
	"packages/cli/__test__/e2e/schema-no-ink.e2e.test.ts": 14,
	"packages/github-commands/__test__/CommandNeutralizer.quote.test.ts": 14,
	"packages/markdown/__test__/lint/rules/MD052.parity.test.ts": 13,
	"packages/bundler/__test__/e2e/sibling-inline.e2e.test.ts": 13,
	"packages/facts/__test__/loopFuzz.property.test.ts": 12,
	"__test__/settle-fixes-copies.test.ts": 11,
	"packages/github-actions/__test__/checkout/Checkout.int.test.ts": 11,
	"packages/markdown/__test__/lint/rules/MD033.parity.test.ts": 11,
	"packages/markdown/__test__/lint/rules/MD053.parity.test.ts": 11,
	"packages/mcp/__test__/e2e/package-tools.e2e.test.ts": 10,
	"packages/bundler/__test__/e2e/ci-meta.e2e.test.ts": 10,
	"packages/git/__test__/integration/GitUntrustedConfig.int.test.ts": 10,
	"packages/cli/__test__/action-build.test.ts": 9,
	"packages/markdown/__test__/lint/rules/MD051.parity.test.ts": 9,
	"packages/bundler/__test__/e2e/inferred-any.e2e.test.ts": 9,
	"packages/bundler/__test__/meta/generate.selfref.int.test.ts": 9,
	"packages/commands/__test__/e2e/Run.e2e.test.ts": 8,
	"packages/markdown/__test__/lint/rules/MD013.parity.test.ts": 8,
	"packages/git/__test__/integration/GitCheckoutExpecting.int.test.ts": 8,
	"packages/markdown/__test__/prose.property.test.ts": 8,
	"packages/kit/__test__/UntrustedText.test.ts": 7,
	"packages/kit/__test__/UntrustedText.property.test.ts": 7,
	"packages/commands/__test__/e2e/RunOnce.e2e.test.ts": 7,
	"packages/markdown/__test__/lint/rules/MD055.parity.test.ts": 7,
	"packages/oauth/__test__/TokenStore.test.ts": 7,
	"packages/mcp-kit/__test__/McpStdio.test.ts": 7,
	"packages/pnpm/__test__/PnpmSettingsLoad.test.ts": 7,
	"__test__/test-builds.test.ts": 6,
	"__test__/test-kinds.test.ts": 6,
	"packages/bundler/__test__/meta/generate.int.test.ts": 6,
	"packages/plugin/__test__/entry.test.ts": 6,
	"packages/lsp/__test__/LspStdio.test.ts": 6,
	"packages/cli-kit/__test__/Render.markdown.oracle.test.ts": 6,
	"packages/cli-kit/__test__/Fmt.sanitize.classes.test.ts": 5,
	"packages/markdown/__test__/lint/rules/MD004.parity.test.ts": 5,
	"packages/cli-kit/__test__/ui/CliUi.live.final.test.ts": 5,
	"packages/github-actions/__test__/Action.signals.int.test.ts": 5,
	"packages/oauth/__test__/Session.test.ts": 5,
	"packages/markdown/__test__/lint/rules/MD059.parity.test.ts": 5,
	"packages/github-commands/__test__/CommandNeutralizer.property.test.ts": 5,
	"packages/markdown/__test__/lint/rules/MD030.parity.test.ts": 5,
	"packages/markdown/__test__/lint/inputs.hostile.test.ts": 169,
	"packages/shell/__test__/shell.hostile.test.ts": 143,
	"packages/kit/__test__/UntrustedText.hostile.test.ts": 45,
	"packages/glob/__test__/glob.hostile.test.ts": 27,
	"packages/markdown/__test__/e2e/pathological.hostile.test.ts": 19,
	"packages/cli-kit/__test__/Fmt.hostile.test.ts": 14,
	"packages/testing/__test__/Growth.hostile.test.ts": 9,
	"packages/yaml/__test__/lint-fix-guard.hostile.test.ts": 9,
	"packages/shell/__test__/ShellScript.hostile.test.ts": 9,
	"packages/lockfiles/__test__/lockfiles.hostile.test.ts": 6,
};

/**
 * {@link FILE_SECONDS} for the `full` tier, where a depth-aware file reads every input and takes many times longer:
 * the files of 5 seconds or more, rounded, as measured on a GitHub runner on 2026-12-27 with coverage off.
 */
export const FULL_DEPTH_SECONDS: Readonly<Record<string, number>> = {
	"packages/walker/__test__/ConfineByRegion.property.test.ts": 315,
	"packages/markdown/__test__/lint/multi-rule-fixes.parity.test.ts": 203,
	"packages/pnpm/__test__/workspaceMoves.property.test.ts": 82,
	"packages/facts/__test__/loopFuzz.property.test.ts": 69,
	"packages/markdown/__test__/lint/rules/MD054.parity.test.ts": 62,
	"packages/oauth/__test__/Session.property.test.ts": 61,
	"packages/cli-kit/__test__/Fmt.sanitize.property.test.ts": 60,
	"packages/markdown/__test__/lint/rules/MD013.parity.test.ts": 55,
	"packages/kit/__test__/UntrustedText.property.test.ts": 49,
	"packages/markdown/__test__/lint/rules/MD052.parity.test.ts": 46,
	"packages/markdown/__test__/lint/rules/MD004.parity.test.ts": 46,
	"packages/markdown/__test__/lint/rules/MD022.parity.test.ts": 44,
	"packages/markdown/__test__/lint/rules/MD060.parity.test.ts": 43,
	"packages/markdown/__test__/lint/rules/MD043.parity.test.ts": 42,
	"packages/git/__test__/integration/GitRef.parity.test.ts": 42,
	"packages/markdown/__test__/lint/rules/MD009.parity.test.ts": 39,
	"packages/markdown/__test__/lint/rules/MD053.parity.test.ts": 38,
	"packages/markdown/__test__/lint/rules/MD030.parity.test.ts": 36,
	"packages/markdown/__test__/lint/rules/MD040.parity.test.ts": 36,
	"packages/markdown/__test__/lint/rules/MD027.parity.test.ts": 36,
	"packages/markdown/__test__/lint/rules/MD041.parity.test.ts": 35,
	"packages/markdown/__test__/lint/rules/MD010.parity.test.ts": 35,
	"packages/markdown/__test__/lint/rules/MD033.parity.test.ts": 34,
	"packages/markdown/__test__/lint/rules/MD025.parity.test.ts": 33,
	"packages/markdown/__test__/lint/rules/MD007.parity.test.ts": 32,
	"packages/github-commands/__test__/CommandNeutralizer.property.test.ts": 30,
	"packages/git/__test__/integration/CommitMessage.parity.test.ts": 28,
	"packages/markdown/__test__/lint/rules/MD031.parity.test.ts": 28,
	"packages/markdown/__test__/lint/rules/MD055.parity.test.ts": 26,
	"packages/markdown/__test__/lint/rules/MD051.parity.test.ts": 26,
	"packages/markdown/__test__/lint/rules/MD003.parity.test.ts": 26,
	"packages/markdown/__test__/lint/fix-content.parity.test.ts": 26,
	"packages/lsp/__test__/LspPositionIndex.property.test.ts": 24,
	"packages/markdown/__test__/lint/rules/MD012.parity.test.ts": 22,
	"packages/markdown/__test__/lint/rules/MD001.parity.test.ts": 22,
	"packages/markdown/__test__/lint/rules/MD035.parity.test.ts": 22,
	"packages/markdown/__test__/lint/rules/MD029.parity.test.ts": 20,
	"packages/markdown/__test__/lint/shared-facts.parity.test.ts": 20,
	"packages/markdown/__test__/lint/rules/MD032.parity.test.ts": 19,
	"packages/markdown/__test__/lint/rules/MD059.parity.test.ts": 19,
	"packages/markdown/__test__/lint/rules/MD036.parity.test.ts": 19,
	"packages/markdown/__test__/lint/rules/MD026.parity.test.ts": 18,
	"packages/markdown/__test__/lint/rules/MD046.parity.test.ts": 18,
	"packages/markdown/__test__/prose.property.test.ts": 17,
	"packages/github/__test__/CheckRunOutput.property.test.ts": 15,
	"packages/markdown/__test__/lint/rules/MD058.parity.test.ts": 15,
	"packages/markdown/__test__/lint/rules/MD049.parity.test.ts": 15,
	"packages/markdown/__test__/lint/rules/MD050.parity.test.ts": 15,
	"packages/markdown/__test__/lint/rules/MD048.parity.test.ts": 15,
	"packages/source/__test__/LineSplitter.property.test.ts": 14,
	"packages/yaml/__test__/lint-fix-values.property.test.ts": 14,
	"packages/markdown/__test__/lint/rules/MD056.parity.test.ts": 13,
	"packages/markdown/__test__/lint/rules/MD034.parity.test.ts": 13,
	"packages/markdown/__test__/lint/rules/MD042.parity.test.ts": 13,
	"packages/markdown/__test__/lint/rules/MD039.parity.test.ts": 12,
	"packages/markdown/__test__/lint/deep-image-labels.parity.test.ts": 11,
	"packages/markdown/__test__/outline.property.test.ts": 11,
	"packages/markdown/__test__/lint/rules/MD024.parity.test.ts": 11,
	"packages/markdown/__test__/lint/differential-harness.parity.test.ts": 10,
	"packages/markdown/__test__/lint/rules/MD044.parity.test.ts": 9,
	"packages/markdown/__test__/lint/rules/MD014.parity.test.ts": 7,
	"packages/kit/__test__/UntrustedText.hazards.property.test.ts": 7,
	"packages/markdown/__test__/lint/rules/MD038.parity.test.ts": 5,
};

/** The seconds a file that is not in the table in use counts for: the mean of the sample-depth files under the cut-off. */
export const DEFAULT_SECONDS = 0.4;

/** One thing Vitest runs: a file, under a project and a pool. */
export interface ShardFile {
	readonly project: string;
	/** Repo-relative, with forward slashes. */
	readonly path: string;
	readonly pool: string;
}

/** The seconds `path` counts for. */
export const secondsOf = (path: string, table: Readonly<Record<string, number>> = FILE_SECONDS): number =>
	(Object.hasOwn(table, path) ? table[path] : undefined) ?? DEFAULT_SECONDS;

/** The table `tier`'s shards are balanced by. */
export const tableOf = (tier: Tier | undefined): Readonly<Record<string, number>> =>
	tier === "full" ? FULL_DEPTH_SECONDS : FILE_SECONDS;

/** By UTF-16 code unit, which, unlike `localeCompare`, is the same on every machine. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * `files` split into `count` shards, each shard slowest first.
 *
 * @remarks
 * Files of equal time are taken by path, project and pool, and shards of equal load by the lowest index, so the
 * result depends on the set of files and not on the order it came in.
 */
export const assignShards = <A>(
	files: ReadonlyArray<A>,
	count: number,
	identify: (file: A) => ShardFile,
	table: Readonly<Record<string, number>> = FILE_SECONDS,
): Array<Array<A>> => {
	const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] as Array<A> }));
	const ordered = files
		.map((file) => {
			const each = identify(file);
			return { file, ...each, seconds: secondsOf(each.path, table) };
		})
		.sort(
			(a, b) =>
				b.seconds - a.seconds || compare(a.path, b.path) || compare(a.project, b.project) || compare(a.pool, b.pool),
		);
	for (const { file, seconds } of ordered) {
		const least = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
		least.seconds += seconds;
		least.files.push(file);
	}
	return shards.map((shard) => shard.files);
};
