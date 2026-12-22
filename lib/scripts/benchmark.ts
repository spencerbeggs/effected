/**
 * Compares the current build of the parser packages with their last npm release, and reports what got slower (#1476).
 *
 * @remarks
 * `pnpm benchmark [package...]` builds nothing: run `pnpm build` for the packages first. It makes two directories
 * outside the workspace, one with the released packages installed from npm and one with the current build copied over
 * their dependencies, and runs `lib/benchmark/worker.mjs` in both. The same file and the same inputs run on both sides,
 * in the same job, so no stored result from another machine is compared, and the difference is the one a consumer sees
 * on upgrade.
 *
 * Each round is a new process per side, because how V8 optimized one process is part of the noise, and the sides take
 * turns so a change in the machine's load reaches both. A case is compared by the median of its rounds. A case that
 * reads slower than the threshold is measured again with twice the rounds before it is reported.
 *
 * It reports and does not gate: a slower case exits 0. It exits 1 when a case cannot run on the current build, or when
 * nothing could be compared. Under GitHub Actions it writes the table to the job summary, the table to the file
 * `BENCHMARK_REPORT` names, and `slower=true` or `slower=false` to the step's output.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PACKAGES = ["glob", "lockfiles", "markdown", "markdown-lint", "shell", "walker"];
/** A case at least this many times as slow as the release is reported. */
const THRESHOLD = 1.25;
const ROUNDS = 5;
const CASE_MS = 500;

/** Without `NODE_OPTIONS`: a pnpm script sets it to load tsx, which the directories lack and the timings must not hold. */
const CHILD_ENV = { ...process.env, NODE_OPTIONS: "" };

interface Manifest {
	readonly version: string;
	readonly dependencies?: Readonly<Record<string, string>>;
	readonly peerDependencies?: Readonly<Record<string, string>>;
}
type Side = "released" | "current";

const manifestAt = (directory: string): Manifest =>
	JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as Manifest;

const builtPackage = (name: string): string => {
	const directory = join(ROOT, "packages", name.replace("@effected/", ""), "dist/prod/npm/pkg");
	if (!existsSync(directory)) throw new Error(`${name} is not built: run pnpm build --filter ${name}`);
	return directory;
};

/** `npm install` in `directory`, which is outside the workspace, so its `devEngines` do not refuse npm. */
const install = (directory: string, specifiers: ReadonlyArray<string>, ...flags: ReadonlyArray<string>): void => {
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "package.json"), JSON.stringify({ name: "benchmark", private: true, type: "module" }));
	execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...flags, ...specifiers], {
		cwd: directory,
		env: CHILD_ENV,
		stdio: ["ignore", "ignore", "inherit"],
	});
};

/** The current build of `names` and every kit package they need, beside their third-party dependencies from npm. */
const installCurrent = (directory: string, names: ReadonlyArray<string>): void => {
	const kit = new Set(names);
	const others = new Map([["effect", manifestAt(join(ROOT, "node_modules/effect")).version]]);
	for (const name of kit) {
		const { dependencies, peerDependencies } = manifestAt(builtPackage(name));
		for (const [dependency, range] of Object.entries({ ...peerDependencies, ...dependencies })) {
			if (dependency.startsWith("@effected/")) kit.add(dependency);
			else if (!others.has(dependency)) others.set(dependency, range);
		}
	}
	// The kit's own peers are copied in below, not installed.
	install(
		directory,
		[...others].map(([name, range]) => `${name}@${range}`),
		"--legacy-peer-deps",
	);
	for (const name of kit) cpSync(builtPackage(name), join(directory, "node_modules", name), { recursive: true });
};

/** The inputs: files of this repository, read once, so both sides time the same bytes. */
const writeInputs = (directory: string): void => {
	mkdirSync(directory, { recursive: true });
	const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 })
		.split("\0")
		.filter((path) => path !== "" && !path.startsWith(".repos/"));
	const concatenated = (paths: ReadonlyArray<string>) =>
		paths.map((path) => readFileSync(join(ROOT, path), "utf8")).join("\n");
	writeFileSync(join(directory, "paths.json"), JSON.stringify(tracked));
	writeFileSync(join(directory, "document.md"), concatenated(["packages/git/README.md", "packages/yaml/README.md"]));
	writeFileSync(join(directory, "pnpm-lock.yaml"), readFileSync(join(ROOT, "pnpm-lock.yaml")));
	writeFileSync(
		join(directory, "script.sh"),
		concatenated(tracked.filter((path) => /^plugin\/(?:hooks|scripts)\/.*\.sh$/.test(path))),
	);
};

const median = (values: ReadonlyArray<number>): number => {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};

interface Row {
	readonly package: string;
	readonly label: string;
	readonly released: number;
	readonly current: number;
}

const main = (): number => {
	const chosen = process.argv.slice(2);
	const unknown = chosen.filter((name) => !PACKAGES.includes(name));
	if (unknown.length > 0) {
		console.error(`No benchmark for ${unknown.join(", ")}. There is one for: ${PACKAGES.join(", ")}`);
		return 2;
	}
	const packages = chosen.length > 0 ? chosen : PACKAGES;
	const names = packages.map((name) => `@effected/${name}`);
	const work = mkdtempSync(join(tmpdir(), "effected-benchmark-"));
	const directoryOf = (side: Side) => join(work, side);
	const failures = new Map<string, string>();
	const rows: Array<Row> = [];
	try {
		install(
			directoryOf("released"),
			names.map((name) => `${name}@latest`),
		);
		installCurrent(directoryOf("current"), names);
		for (const side of ["released", "current"] as const) {
			cpSync(join(ROOT, "lib/benchmark/worker.mjs"), join(directoryOf(side), "worker.mjs"));
			writeInputs(join(directoryOf(side), "inputs"));
		}

		/** One process: each case's time, or `undefined` when the package's cases do not run on that side. */
		const measure = (side: Side, name: string): Readonly<Record<string, number>> | undefined => {
			const child = spawnSync(process.execPath, ["worker.mjs", name, String(CASE_MS)], {
				cwd: directoryOf(side),
				env: CHILD_ENV,
				encoding: "utf8",
				timeout: 120_000,
			});
			if (child.status === 0) return JSON.parse(child.stdout) as Record<string, number>;
			failures.set(`${side} ${name}`, child.stderr.trim().split("\n").slice(0, 8).join("\n") || `${child.signal}`);
			return undefined;
		};
		const compare = (name: string, rounds: number): ReadonlyArray<Row> => {
			const times: Record<Side, Array<Readonly<Record<string, number>>>> = { released: [], current: [] };
			for (let round = 0; round < rounds; round += 1) {
				const order: ReadonlyArray<Side> = round % 2 === 0 ? ["released", "current"] : ["current", "released"];
				for (const side of order) {
					const measured = measure(side, name);
					if (measured === undefined) return [];
					times[side].push(measured);
				}
			}
			return Object.keys(times.current[0] ?? {}).map((label) => ({
				package: name,
				label,
				released: median(times.released.map((each) => each[label] ?? Number.NaN)),
				current: median(times.current.map((each) => each[label] ?? Number.NaN)),
			}));
		};
		for (const name of packages) {
			const first = compare(name, ROUNDS);
			rows.push(...(first.some(isSlower) ? compare(name, ROUNDS * 2) : first));
		}

		const slower = rows.filter(isSlower);
		const versionOf = (side: Side, name: string) => manifestAt(join(directoryOf(side), "node_modules", name)).version;
		const effects = (["released", "current"] as const).map((side) => versionOf(side, "effect"));
		const report = [
			`${slower.length} of ${rows.length} cases are at least ${Math.round((THRESHOLD - 1) * 100)}% slower than the last npm release.`,
			...(effects[0] === effects[1]
				? []
				: [`The release ran on effect ${effects[0]} and this build on ${effects[1]}.`]),
			"",
			"| Package | Released version | Case | Released (ms) | Current (ms) | Change |",
			"| :-- | :-- | :-- | --: | --: | --: |",
			...rows.map((row) => {
				const change = `${row.current >= row.released ? "+" : ""}${Math.round((row.current / row.released - 1) * 100)}%`;
				const cells = [row.package, versionOf("released", `@effected/${row.package}`), row.label];
				const times = [row.released.toFixed(3), row.current.toFixed(3), isSlower(row) ? `**${change}**` : change];
				return `| ${[...cells, ...times].join(" | ")} |`;
			}),
			...[...failures].flatMap(([what, why]) => ["", `Not compared: ${what} did not run.`, "", "```text", why, "```"]),
			"",
		].join("\n");
		console.log(report);
		const { GITHUB_STEP_SUMMARY, GITHUB_OUTPUT, BENCHMARK_REPORT } = process.env;
		if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, report);
		if (BENCHMARK_REPORT) writeFileSync(BENCHMARK_REPORT, report);
		if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `slower=${slower.length > 0}\n`);
		return rows.length === 0 || [...failures.keys()].some((what) => what.startsWith("current ")) ? 1 : 0;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
};

const isSlower = (row: Row): boolean => row.current / row.released >= THRESHOLD;

process.exitCode = main();
