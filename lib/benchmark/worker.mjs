// Times one package's cases, in the process and the directory `lib/scripts/benchmark.ts` starts it in. It is copied
// beside a `node_modules` that holds either the released packages or the current build, so the same file imports each
// through its public entry points. Plain JavaScript, so no loader stands between Node and the code it times.
//
// `node worker.mjs <package> <milliseconds per case>` prints one line of JSON: the CPU milliseconds of the fastest
// run of each case. The fastest, because other load only ever adds time.
import { readFileSync } from "node:fs";
import { posix as path } from "node:path";

const read = (name) => readFileSync(new URL(`./inputs/${name}`, import.meta.url), "utf8");

/** Each package's cases. A case returns its result, so the work cannot be optimized away. */
const PACKAGES = {
	glob: async () => {
		const { GlobPattern, GlobSet } = await import("@effected/glob");
		const { Result } = await import("effect");
		const compile = (source) => Result.getOrThrow(GlobPattern.compileResult(source));
		const paths = JSON.parse(read("paths.json"));
		const sources = ["**/*.ts", "packages/*/src/**/*.{ts,tsx}", "**/__test__/**/!(*.int).test.ts", "okf/**/[a-m]*.md"];
		const patterns = sources.map(compile);
		const set = Result.getOrThrow(GlobSet.compileResult([...sources, "!**/dist/**"]));
		return {
			compile: () => sources.map(compile),
			"match paths": () => paths.filter((path) => patterns.some((pattern) => pattern.matches(path))).length,
			"match paths in a set": () => paths.filter((path) => set.matches(path)).length,
		};
	},
	markdown: async () => {
		const Markdown = await import("@effected/markdown/Markdown");
		const MarkdownDocument = await import("@effected/markdown/MarkdownDocument");
		const { Result } = await import("effect");
		const source = read("document.md");
		const document = Result.getOrThrow(Markdown.parseResult(source));
		return {
			parse: () => Result.getOrThrow(Markdown.parseResult(source)),
			"parse a document": () => Result.getOrThrow(MarkdownDocument.parseResult(source)),
			stringify: () => Result.getOrThrow(Markdown.stringifyResult(document)),
		};
	},
	"markdown-lint": async () => {
		const { MarkdownLint } = await import("@effected/markdown-lint");
		const { rules } = await import("@effected/markdown-lint/rules/all");
		const source = read("document.md");
		return { "lint with every rule": () => MarkdownLint.lint(source, rules) };
	},
	shell: async () => {
		const { ShellSyntax } = await import("@effected/shell");
		const source = read("script.sh");
		return {
			parse: () => ShellSyntax.parse(source),
			"parse and list commands": () => ShellSyntax.parse(source).allCommands(),
		};
	},
	lockfiles: async () => {
		const { Lockfile } = await import("@effected/lockfiles");
		const { Effect } = await import("effect");
		const source = read("pnpm-lock.yaml");
		return { "parse a pnpm lockfile": () => Effect.runSync(Lockfile.parse(source, { format: "pnpm" })) };
	},
	walker: async () => {
		const { descendSync } = await import("@effected/walker");
		const { GlobPattern } = await import("@effected/glob");
		const { Result } = await import("effect");
		const fileSystem = treeOf(JSON.parse(read("paths.json")));
		const pattern = Result.getOrThrow(GlobPattern.compileResult("packages/*/src/**/*.ts"));
		return { "descend a tree": () => descendSync(pattern, { cwd: "/repo", fileSystem, path }) };
	},
};

/** The walker's file port over a list of paths, in memory, so the disk is no part of the measurement. */
const treeOf = (paths) => {
	const directories = new Map([["/repo", new Set()]]);
	const files = new Set();
	for (const each of paths) {
		const full = `/repo/${each}`;
		files.add(full);
		for (let child = full; child !== "/repo"; child = path.dirname(child)) {
			const parent = path.dirname(child);
			if (!directories.has(parent)) directories.set(parent, new Set());
			directories.get(parent).add(path.basename(child));
		}
	}
	const missing = (name) => Object.assign(new Error(`ENOENT: ${name}`), { code: "ENOENT" });
	const stat = (name) => {
		const isDirectory = directories.has(name);
		if (!isDirectory && !files.has(name)) throw missing(name);
		return {
			isFile: () => !isDirectory,
			isDirectory: () => isDirectory,
			isSymbolicLink: () => false,
			mtimeMs: 0,
			size: 0,
		};
	};
	return {
		stat,
		lstat: stat,
		realPath: (name) => name,
		readDirectory: (name) => {
			const entries = directories.get(name);
			if (entries === undefined) throw missing(name);
			return [...entries];
		},
		readFile: () => "",
	};
};

const [name, budget] = process.argv.slice(2);
const cases = await PACKAGES[name]();
const results = {};
for (const [label, run] of Object.entries(cases)) {
	let fastest = Number.POSITIVE_INFINITY;
	const cpu = () => {
		const { user, system } = process.cpuUsage();
		return (user + system) / 1000;
	};
	// Batches of at least 5 ms, since a shorter one measures mostly the clock's own resolution.
	let batch = 1;
	const until = performance.now() + Number(budget);
	do {
		const from = cpu();
		for (let index = 0; index < batch; index += 1) globalThis.benchmarkSink = run();
		const spent = cpu() - from;
		if (spent < 5) batch *= 2;
		else fastest = Math.min(fastest, spent / batch);
	} while (performance.now() < until || fastest === Number.POSITIVE_INFINITY);
	results[label] = fastest;
}
console.log(JSON.stringify(results));
