#!/usr/bin/env node
// List outdated dependencies that are pinned DIRECTLY in a manifest -- i.e.
// NOT via `catalog:` (those move when the config dependency supplying the
// catalog is bumped) and NOT `workspace:`. Wraps `pnpm outdated -r --json`
// and checks each dependent's own package.json specifier.
//
// Usage: node outdated-direct.mjs            (run from the workspace root)
//
// Prints `<name> <current> -> <latest>  [<type>] in <pkg> (<specifier>)`,
// one line per (package, dependent), on stdout. When no line qualifies it
// prints one summary line on stderr instead, such as `outdated-direct: 3
// outdated, 0 pinned directly (all through catalog: or workspace:)`, so a
// clean result is never silent and stdout stays parseable.
// A line whose latest is outside the caret range of its current version
// (a new major, or a new minor of a 0.x package) carries `[major]` after the
// latest version: read that package's changelog or upgrade notes before
// bumping it.
//
// Exit codes: 0 done, 1 a pnpm command failed (its stderr is passed through).
// `pnpm outdated` exits 1 when something is outdated; that exit counts as
// success only when its stdout is parseable JSON and not pnpm's error object
// (`{"error": {"code", "message"}}`, printed when the registry fails).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** `[major, minor, patch]` of a version, or undefined when it does not start with three numbers. */
const parts = (version) => {
	const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? ""));
	return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
};

/**
 * Whether `latest` is outside the caret range of `current`: the leftmost
 * non-zero component of `current` differs. `6.3.4 -> 7.0.6` and
 * `0.3.1 -> 0.4.0` cross; `6.3.4 -> 6.9.0` does not. An unreadable version
 * never crosses.
 */
export const crossesMajor = (current, latest) => {
	const a = parts(current);
	const b = parts(latest);
	if (!a || !b) return false;
	const index = a[0] !== 0 ? 0 : a[1] !== 0 ? 1 : 2;
	for (let i = 0; i <= index; i++) if (a[i] !== b[i]) return true;
	return false;
};

class PnpmFailed extends Error {}

/**
 * Run pnpm and parse its JSON stdout. Exit 0 succeeds; `okExit` names a
 * non-zero exit that still carries a report. Any other exit, or a report that
 * is not JSON, throws with pnpm's stderr.
 */
const runJson = (argv, okExit = []) => {
	let stdout;
	let status = 0;
	let stderr = "";
	try {
		stdout = execFileSync("pnpm", argv, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
	} catch (err) {
		if (!okExit.includes(err.status)) {
			stderr = String(err.stderr ?? "").trim();
			const code = err.status ?? err.code ?? "no exit code";
			throw new PnpmFailed(`pnpm ${argv.join(" ")} failed (${code})${stderr ? `:\n${stderr}` : ""}`);
		}
		stdout = err.stdout ?? "";
		status = err.status;
		stderr = String(err.stderr ?? "").trim();
	}
	let report;
	try {
		// Exit 0 may print nothing; a non-zero exit counts only with a report.
		report = JSON.parse(stdout.trim() === "" && status === 0 ? "null" : stdout);
	} catch {
		const said = [stderr, stdout.trim().slice(0, 2000)].filter(Boolean).join("\n");
		throw new PnpmFailed(`pnpm ${argv.join(" ")} exited ${status} with no JSON report${said ? `:\n${said}` : ""}`);
	}
	if (isPnpmError(report)) {
		const { code, message } = report.error;
		const said = [stderr, [code, message].filter(Boolean).join(": ")].filter(Boolean).join("\n");
		throw new PnpmFailed(`pnpm ${argv.join(" ")} exited ${status} with an error${said ? `:\n${said}` : ""}`);
	}
	return report;
};

/**
 * Whether a JSON report is pnpm's own error object, `{"error": {"code", "message"}}`,
 * which `pnpm outdated --json` prints on stdout with exit 1 when the registry
 * fails. An outdated package named `error` carries `current` and `latest`
 * instead, so it is not mistaken for one.
 */
export const isPnpmError = (report) => {
	const error = report?.error;
	if (error === null || typeof error !== "object" || Array.isArray(error)) return false;
	return ("code" in error || "message" in error) && !("current" in error) && !("latest" in error);
};

const main = () => {
	// `pnpm outdated` exits 1 when anything is outdated; stdout is still the report.
	const outdated = runJson(["outdated", "-r", "--json"], [1]) ?? {};
	const projects = runJson(["ls", "-r", "--depth", "-1", "--json"]) ?? [];
	const pathOf = new Map(projects.map((p) => [p.name, p.path]));

	let printed = 0;
	for (const [name, info] of Object.entries(outdated)) {
		for (const dependent of info.dependentPackages ?? []) {
			const dir = pathOf.get(dependent.name) ?? dependent.location;
			if (!dir) continue;
			const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
			const spec =
				manifest.dependencies?.[name] ??
				manifest.devDependencies?.[name] ??
				manifest.optionalDependencies?.[name] ??
				manifest.peerDependencies?.[name];
			if (!spec || spec.startsWith("catalog:") || spec.startsWith("workspace:")) continue;
			const major = crossesMajor(info.current, info.latest) ? " [major]" : "";
			console.log(
				`${name} ${info.current} -> ${info.latest}${major}  [${info.dependencyType}] in ${dependent.name} (${spec})`,
			);
			printed++;
		}
	}
	if (printed === 0) {
		const count = Object.keys(outdated).length;
		process.stderr.write(
			`outdated-direct: ${count} outdated, 0 pinned directly${count === 0 ? "" : " (all through catalog: or workspace:)"}\n`,
		);
	}
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		main();
	} catch (err) {
		process.stderr.write(`outdated-direct: ${err instanceof PnpmFailed ? err.message : err.stack}\n`);
		process.exitCode = 1;
	}
}
