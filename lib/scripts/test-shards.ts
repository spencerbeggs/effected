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

/**
 * The seconds of each test file that takes 5 or more, rounded, as measured on a GitHub runner on 2026-12-27, with
 * coverage on. Repo-relative; `__test__/test-shards.test.ts` fails when one no longer exists. A file under the
 * cut-off counts for {@link DEFAULT_SECONDS}.
 */
export const FILE_SECONDS: Readonly<Record<string, number>> = {
	"packages/walker/__test__/ConfineByRegion.property.test.ts": 37,
	"packages/markdown-lint/__test__/rules/MD054.parity.test.ts": 32,
	"__test__/span-index.test.ts": 30,
	"packages/cli/__test__/e2e/action-build.e2e.test.ts": 20,
	"packages/shell/__test__/ShellScript.test.ts": 18,
	"packages/bundler/__test__/e2e/package-control-bytes.e2e.test.ts": 18,
	"packages/markdown-lint/__test__/multi-rule-fixes.parity.test.ts": 18,
	"packages/mcp-kit/__test__/McpGuard.test.ts": 17,
	"packages/pnpm/__test__/workspaceMoves.property.test.ts": 17,
	"packages/bundler/__test__/e2e/copy-assets.e2e.test.ts": 16,
	"packages/markdown-lint/__test__/rules/MD032.parity.test.ts": 15,
	"packages/bundler/__test__/e2e/next-version-marker.e2e.test.ts": 15,
	"__test__/invisible-character-tables.test.ts": 14,
	"packages/cli/__test__/e2e/schema-no-ink.e2e.test.ts": 14,
	"packages/github-commands/__test__/CommandNeutralizer.quote.test.ts": 14,
	"packages/markdown-lint/__test__/rules/MD052.parity.test.ts": 13,
	"packages/bundler/__test__/e2e/sibling-inline.e2e.test.ts": 13,
	"packages/facts/__test__/loopFuzz.property.test.ts": 12,
	"__test__/settle-fixes-copies.test.ts": 11,
	"packages/github-actions/__test__/checkout/Checkout.int.test.ts": 11,
	"packages/markdown-lint/__test__/rules/MD033.parity.test.ts": 11,
	"packages/markdown-lint/__test__/rules/MD053.parity.test.ts": 11,
	"packages/mcp/__test__/e2e/package-tools.e2e.test.ts": 10,
	"packages/bundler/__test__/e2e/ci-meta.e2e.test.ts": 10,
	"packages/git/__test__/integration/GitUntrustedConfig.int.test.ts": 10,
	"packages/cli/__test__/action-build.test.ts": 9,
	"packages/markdown-lint/__test__/rules/MD051.parity.test.ts": 9,
	"packages/bundler/__test__/e2e/inferred-any.e2e.test.ts": 9,
	"packages/bundler/__test__/meta/generate.selfref.int.test.ts": 9,
	"packages/commands/__test__/e2e/Run.e2e.test.ts": 8,
	"packages/markdown-lint/__test__/rules/MD013.parity.test.ts": 8,
	"packages/git/__test__/integration/GitCheckoutExpecting.int.test.ts": 8,
	"packages/markdown/__test__/prose.property.test.ts": 8,
	"packages/kit/__test__/UntrustedText.test.ts": 7,
	"packages/kit/__test__/UntrustedText.property.test.ts": 7,
	"packages/commands/__test__/e2e/RunOnce.e2e.test.ts": 7,
	"packages/markdown-lint/__test__/rules/MD055.parity.test.ts": 7,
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
	"packages/markdown-lint/__test__/rules/MD004.parity.test.ts": 5,
	"packages/cli-kit/__test__/ui/CliUi.live.final.test.ts": 5,
	"packages/github-actions/__test__/Action.signals.int.test.ts": 5,
	"packages/oauth/__test__/Session.test.ts": 5,
	"packages/markdown-lint/__test__/rules/MD059.parity.test.ts": 5,
	"packages/github-commands/__test__/CommandNeutralizer.property.test.ts": 5,
	"packages/markdown-lint/__test__/rules/MD030.parity.test.ts": 5,
};

/** The seconds a file that is not in {@link FILE_SECONDS} counts for: the mean of the files under the cut-off. */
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
