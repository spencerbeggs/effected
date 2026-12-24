/**
 * Fail when `@effected/plugin`'s built package is stale against what it bundles.
 *
 * The carrier inlines the tool (`@effected/cli`, `@effected/mcp`, `@effected/engine`, `@effected/bundler`,
 * `@effected/schemastore` and the kit beneath them) into its own chunks, so its built manifest names no
 * `@effected/*` dependency and a downstream that links `dist/prod/npm/pkg` gets exactly what the last build held. A
 * change to any bundled package reaches that downstream only through a fresh carrier build. This is the gate to run
 * before a dogfood handoff that links the carrier.
 *
 * Stale means any of: the built manifest is missing; its `version` is not the source manifest's; or
 * `dist/prod/issues.json`'s `generatedAt` predates the newest modification time among the inputs of the carrier and
 * of every package it bundles. The bundled set is derived, not listed: the carrier's own workspace `@effected/*`
 * dependencies of every kind (its devDependencies include `@effected/testing`, which the `./testing` partition
 * inlines), then the transitive closure over each member's `dependencies` and `peerDependencies`. A member's inputs
 * are its `src/` and `public/` trees, its `package.json` and its `effected.toml`. Modification times catch an
 * uncommitted edit, which a commit time would not; a checkout that touches files can only err toward "stale".
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const CARRIER = "@effected/plugin";
export const REMEDY = "pnpm build --filter @effected/plugin";

interface Manifest {
	readonly name?: string;
	readonly version?: string;
	readonly dependencies?: Record<string, string>;
	readonly devDependencies?: Record<string, string>;
	readonly peerDependencies?: Record<string, string>;
}

/** One input file and when it last changed. */
export interface Newest {
	readonly file: string;
	readonly mtimeMs: number;
}

export type Verdict =
	| {
			readonly _tag: "Fresh";
			readonly version: string;
			readonly generatedAt: string;
			readonly bundled: readonly string[];
	  }
	| { readonly _tag: "Stale"; readonly reasons: readonly string[]; readonly bundled: readonly string[] };

function readJson<T>(file: string): T | undefined {
	try {
		return JSON.parse(readFileSync(file, "utf8")) as T;
	} catch {
		return undefined;
	}
}

/** Every workspace package under `packages/*`, by name. */
export function workspacePackages(root: string): ReadonlyMap<string, string> {
	const out = new Map<string, string>();
	const base = join(root, "packages");
	if (!existsSync(base)) return out;
	for (const entry of readdirSync(base, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const dir = join(base, entry.name);
		const name = readJson<Manifest>(join(dir, "package.json"))?.name;
		if (name !== undefined) out.set(name, dir);
	}
	return out;
}

function workspaceEdges(deps: Record<string, string> | undefined, packages: ReadonlyMap<string, string>): string[] {
	return Object.entries(deps ?? {})
		.filter(([name, range]) => range.startsWith("workspace:") && packages.has(name))
		.map(([name]) => name);
}

/** The packages the carrier bundles, sorted, the carrier excluded. */
export function bundledSet(root: string, packages = workspacePackages(root)): readonly string[] {
	const carrierDir = packages.get(CARRIER);
	if (carrierDir === undefined) return [];
	const carrier = readJson<Manifest>(join(carrierDir, "package.json")) ?? {};
	const seen = new Set<string>();
	const queue = [
		...workspaceEdges(carrier.dependencies, packages),
		...workspaceEdges(carrier.devDependencies, packages),
		...workspaceEdges(carrier.peerDependencies, packages),
	];
	while (queue.length > 0) {
		const name = queue.shift() as string;
		if (name === CARRIER || seen.has(name)) continue;
		seen.add(name);
		const manifest = readJson<Manifest>(join(packages.get(name) as string, "package.json")) ?? {};
		queue.push(
			...workspaceEdges(manifest.dependencies, packages),
			...workspaceEdges(manifest.peerDependencies, packages),
		);
	}
	return [...seen].sort();
}

function newestUnder(path: string, current: Newest | undefined): Newest | undefined {
	if (!existsSync(path)) return current;
	const stat = statSync(path);
	if (stat.isFile())
		return current === undefined || stat.mtimeMs > current.mtimeMs ? { file: path, mtimeMs: stat.mtimeMs } : current;
	if (!stat.isDirectory()) return current;
	let best = current;
	for (const entry of readdirSync(path, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === "dist") continue;
		best = newestUnder(join(path, entry.name), best);
	}
	return best;
}

/** The most recently modified input of one package directory. */
export function newestInput(dir: string, current?: Newest): Newest | undefined {
	let best = current;
	for (const part of ["src", "public", "package.json", "effected.toml"]) best = newestUnder(join(dir, part), best);
	return best;
}

/** Decide whether the carrier's `dist/prod` is current. */
export function checkCarrier(root: string): Verdict {
	const packages = workspacePackages(root);
	const carrierDir = packages.get(CARRIER);
	if (carrierDir === undefined)
		return { _tag: "Stale", reasons: [`${CARRIER} is not a workspace package under ${root}`], bundled: [] };
	const bundled = bundledSet(root, packages);
	const reasons: string[] = [];

	const sourceVersion = readJson<Manifest>(join(carrierDir, "package.json"))?.version;
	const builtManifest = join(carrierDir, "dist/prod/npm/pkg/package.json");
	const builtVersion = readJson<Manifest>(builtManifest)?.version;
	if (builtVersion === undefined) reasons.push(`no built manifest at ${relative(root, builtManifest)}`);
	// A local build of a bumped package adds the next version as build metadata: `0.17.0+next.0.18.0`.
	else if (builtVersion.replace(/\+next\..*$/, "") !== sourceVersion)
		reasons.push(`built version ${builtVersion} is not the source version ${sourceVersion ?? "(none)"}`);

	const issuesFile = join(carrierDir, "dist/prod/issues.json");
	const generatedAt = readJson<{ generatedAt?: string }>(issuesFile)?.generatedAt;
	const builtMs = generatedAt === undefined ? Number.NaN : Date.parse(generatedAt);
	if (Number.isNaN(builtMs)) reasons.push(`no readable generatedAt in ${relative(root, issuesFile)}`);
	else {
		let newest = newestInput(carrierDir);
		for (const name of bundled) newest = newestInput(packages.get(name) as string, newest);
		if (newest !== undefined && newest.mtimeMs > builtMs)
			reasons.push(
				`built ${generatedAt}, but ${relative(root, newest.file)} changed later (${new Date(newest.mtimeMs).toISOString()})`,
			);
	}

	return reasons.length === 0
		? { _tag: "Fresh", version: builtVersion as string, generatedAt: generatedAt as string, bundled }
		: { _tag: "Stale", reasons, bundled };
}

/** The report a run prints. */
export function renderVerdict(verdict: Verdict): string {
	const set = `${verdict.bundled.length} bundled workspace packages`;
	if (verdict._tag === "Fresh")
		return `${CARRIER} ${verdict.version} is fresh: built ${verdict.generatedAt}, after every input of it and its ${set}.\n`;
	const lines = verdict.reasons.map((reason) => `  - ${reason}\n`).join("");
	return `${CARRIER}'s build is stale (checked against its ${set}):\n${lines}Rebuild it: ${REMEDY}\n`;
}

const DEFAULT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

if (import.meta.main) {
	const at = process.argv.indexOf("--root");
	const root = at === -1 ? DEFAULT_ROOT : (process.argv[at + 1] ?? DEFAULT_ROOT);
	const verdict = checkCarrier(root);
	const report = renderVerdict(verdict);
	if (verdict._tag === "Fresh") process.stdout.write(report);
	else {
		process.stderr.write(report);
		process.exitCode = 1;
	}
}
