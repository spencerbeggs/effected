#!/usr/bin/env node
// List outdated dependencies that are pinned DIRECTLY in a manifest -- i.e.
// NOT via `catalog:` (those move when the config dependency supplying the
// catalog is bumped) and NOT `workspace:`. Wraps `pnpm outdated -r --json`
// and checks each dependent's own package.json specifier.
//
// Usage: node outdated-direct.mjs            (run from the workspace root)
//
// Prints `<name> <current> -> <latest>  [<type>] in <pkg> (<specifier>)`,
// one line per (package, dependent). Prints nothing when all are current.
// A line whose latest is outside the caret range of its current version
// (a new major, or a new minor of a 0.x package) carries `[major]` after the
// latest version: read that package's changelog or upgrade notes before
// bumping it.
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

const run = (argv) => {
	try {
		return execFileSync("pnpm", argv, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
	} catch (err) {
		// `pnpm outdated` exits 1 when anything is outdated; stdout is still the report.
		return err.stdout ?? "";
	}
};

const main = () => {
	const outdated = JSON.parse(run(["outdated", "-r", "--json"]) || "{}");
	const projects = JSON.parse(run(["ls", "-r", "--depth", "-1", "--json"]) || "[]");
	const pathOf = new Map(projects.map((p) => [p.name, p.path]));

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
		}
	}
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
