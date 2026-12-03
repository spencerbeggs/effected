/**
 * The Effect language service's findings across the kit, counted by rule: `pnpm lint:effect` (#1484).
 *
 * @remarks
 * Every package's `types:check` already runs `effect-tsgo tsc --noEmit`, where an Effect error fails and a warning
 * does not. Turbo prints nothing for a task that passed, so the warnings are never seen there. This runs the same
 * compiler in every package and counts what the rules report, which is the backlog. It exits 0 whatever it finds;
 * `--strict` makes an error or a warning exit 1, and `--verbose` lists the warnings. See
 * `okf/decisions/effect-language-service.md`.
 *
 * The first line printed is the compiler `effect-tsgo` chose. When the installed `typescript` is not a version the
 * `@effect/tsgo` release ships, it runs an older one and says nothing; `__test__/effect-tsgo-compiler.test.ts`
 * is what refuses that pair, and this line is where a person sees it.
 *
 * `incremental` is off so the run neither reads nor writes the build info `types:check` keeps in `dist`.
 */
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../..");
const BIN = join(ROOT, "node_modules/.bin/effect-tsgo");
const run = promisify(execFile);

/** One finding line: `path(line,col): severity TSnnnn: message effect(rule)`. */
const FINDING = /^(.+?\(\d+,\d+\)): (error|warning|suggestion|message) TS\d+: (.*?)(?: effect\((\w+)\))?$/;

export interface Finding {
	readonly package: string;
	readonly location: string;
	readonly severity: string;
	/** The Effect rule, or `typescript` for a diagnostic the compiler itself raised. */
	readonly rule: string;
	readonly message: string;
}

const TAG = / effect\((\w+)\)$/;

/**
 * The findings in one package's compiler output.
 *
 * @remarks
 * A long Effect message runs over several lines and carries its `effect(rule)` tag on the last one, so a
 * diagnostic with no tag takes the first tag found on the lines that follow it, up to the next diagnostic.
 */
export const parseFindings = (pkg: string, output: string): ReadonlyArray<Finding> => {
	const findings: Array<Finding> = [];
	let open = false;
	for (const line of output.split("\n")) {
		const match = FINDING.exec(line);
		if (match === null) {
			const last = findings.at(-1);
			const tag = TAG.exec(line)?.[1];
			if (open && last !== undefined && tag !== undefined) {
				findings[findings.length - 1] = { ...last, rule: tag };
				open = false;
			}
			continue;
		}
		const [, location = "", severity = "", message = "", rule] = match;
		findings.push({ package: pkg, location, severity, rule: rule ?? "typescript", message });
		open = rule === undefined;
	}
	return findings;
};

const packages = (only: ReadonlyArray<string>): ReadonlyArray<string> =>
	readdirSync(join(ROOT, "packages"))
		.filter((name) => existsSync(join(ROOT, "packages", name, "tsconfig.json")))
		.filter((name) => only.length === 0 || only.includes(name))
		.sort();

const check = async (pkg: string): Promise<ReadonlyArray<Finding>> => {
	const cwd = join(ROOT, "packages", pkg);
	// A non-zero exit is the compiler saying it found something, and the output is still the report.
	const output = await run(BIN, ["tsc", "--noEmit", "--incremental", "false", "--pretty", "false"], {
		cwd,
		maxBuffer: 1 << 28,
	}).then(
		(done) => done.stdout,
		(failed: { readonly stdout?: string; readonly message: string }) => failed.stdout ?? failed.message,
	);
	return parseFindings(pkg, output);
};

const main = async (argv: ReadonlyArray<string>): Promise<number> => {
	const strict = argv.includes("--strict");
	const verbose = argv.includes("--verbose");
	const only = argv.filter((arg) => !arg.startsWith("--"));
	if (!existsSync(BIN)) {
		console.error("effect-tsgo is not installed: run pnpm install.");
		return 1;
	}
	const installed = (
		JSON.parse(readFileSync(join(ROOT, "node_modules/typescript/package.json"), "utf8")) as { version: string }
	).version;
	const chosen = spawnSync(BIN, ["tsc", "-v"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
	console.log(`${chosen} (installed typescript ${installed})`);
	if (!chosen.includes(`${installed}+`)) {
		console.log(`effect-tsgo ships no build of typescript ${installed}: this report ran on the compiler above.`);
	}

	const queue = [...packages(only)];
	const findings: Array<Finding> = [];
	await Promise.all(
		Array.from({ length: Math.min(availableParallelism(), 8) }, async () => {
			for (let pkg = queue.shift(); pkg !== undefined; pkg = queue.shift()) findings.push(...(await check(pkg)));
		}),
	);

	const count = (severity: string) => findings.filter((finding) => finding.severity === severity).length;
	const byRule = new Map<string, number>();
	for (const { rule, severity } of findings) {
		const key = `${severity} ${rule}`;
		byRule.set(key, (byRule.get(key) ?? 0) + 1);
	}
	const shown = findings
		.filter((finding) => verbose || finding.severity === "error")
		.sort((a, b) => `${a.package}/${a.location}`.localeCompare(`${b.package}/${b.location}`));
	for (const { package: pkg, location, severity, rule, message } of shown) {
		console.log(`packages/${pkg}/${location}: ${severity} ${rule}: ${message}`);
	}
	for (const [key, total] of [...byRule].sort((a, b) => b[1] - a[1]))
		console.log(`${String(total).padStart(6)}  ${key}`);
	console.log(
		`${count("error")} errors, ${count("warning")} warnings${verbose ? "" : " (--verbose lists the warnings)"}.`,
	);
	return strict && count("error") + count("warning") > 0 ? 1 : 0;
};

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	process.exitCode = await main(process.argv.slice(2));
}
