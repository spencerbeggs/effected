/**
 * The pre-commit check that `plugin/builds` still matches the plugin source being committed (#1808).
 *
 * @remarks
 * The hook's formatters rewrite staged plugin source, and the committed builds then lag it, which showed only at
 * push. `lib/configs/lint-staged.config.ts` runs this after each formatter that can write plugin source, so the last
 * formatter to finish is always followed by a check of what it left. It fails with the rebuild command and rebuilds
 * nothing: a build reads the whole of `plugin/`, so one made here would commit other unfinished edits.
 *
 * Only drift that belongs to a staged file fails the commit. Someone else's unfinished page in a shared checkout
 * does not. The pre-push hook and `pnpm plugin:check` still judge all of it.
 */
import { spawnSync } from "node:child_process";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** What pluginfinity builds from, relative to `plugin/`. `scripts/`, `__test__/` and `builds/` are not in it. */
const SOURCES = /^(?:(?:skills|agents|hooks|monitors|bin|lib)\/.+|pluginfinity\.config\.ts|package\.json)$/;

/** The staged `files` that pluginfinity builds from, relative to `plugin/`. */
export const pluginSources = (files: ReadonlyArray<string>, root: string): ReadonlyArray<string> => {
	const plugin = join(root, "plugin");
	return files.flatMap((file) => {
		const rel = relative(plugin, resolve(root, file));
		if (isAbsolute(rel)) return [];
		const path = rel.split(sep).join("/");
		return SOURCES.test(path) ? [path] : [];
	});
};

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

/** The lint-staged task: the check over the staged plugin source, or no command when there is none. */
export const pluginBuildCommands = (files: ReadonlyArray<string>, root: string): Array<string> => {
	const sources = pluginSources(files, root);
	return sources.length === 0
		? []
		: [`pnpm exec tsx lib/scripts/staged-plugin-builds.ts ${sources.map((path) => quote(`plugin/${path}`)).join(" ")}`];
};

/**
 * Whether the drift `pluginfinity build --check` reported in `output` belongs to one of the staged `sources`.
 *
 * @remarks
 * A skill file keeps its path in every build and an agent keeps its name, so drift in those is matched by path.
 * Any other source (a hook, the config, the manifest) can change any build file, and output that is not a drift
 * report means the source does not build at all, so both count as the commit's own.
 */
export const ownsDrift = (output: string, sources: ReadonlyArray<string>): boolean => {
	if (!output.includes("builds are out of date")) return true;
	const drifted = output.split(/[\s,;"]+/);
	return sources.some((source) => {
		if (source.startsWith("skills/")) return drifted.includes(source);
		const agent = /^agents\/(.+)\.md$/.exec(source)?.[1];
		return agent === undefined || drifted.some((path) => `/${path}`.includes(`/agents/${agent}.`));
	});
};

/** What a failed commit prints. The formatters run first: lint-staged undoes their edits when a task fails. */
export const REMEDY = [
	"plugin/builds is out of date with the plugin source in this commit. Format, rebuild, stage both, commit again:",
	"  pnpm lint:fix && pnpm lint:md:fix",
	"  pnpm build --filter @effected/ai-plugins",
	"  git add plugin/builds, and the plugin source the formatters changed",
	"(Format first: this hook formats too, but lint-staged undid that when this check failed.)",
].join("\n");

const main = (files: ReadonlyArray<string>): void => {
	const root = fileURLToPath(new URL("../..", import.meta.url));
	const sources = pluginSources(files, root);
	if (sources.length === 0) return;
	const run = spawnSync("pnpm", ["exec", "pluginfinity", "build", "--check", "--human"], {
		cwd: join(root, "plugin"),
		encoding: "utf8",
	});
	if (run.status === 0) return;
	const output = `${run.stdout ?? ""}${run.stderr ?? ""}${run.error?.message ?? ""}`;
	if (!ownsDrift(output, sources)) return;
	process.stderr.write(`${output.trimEnd()}\n\n${REMEDY}\n`);
	process.exitCode = 1;
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2));
}
