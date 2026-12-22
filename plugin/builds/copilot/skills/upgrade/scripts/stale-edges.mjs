#!/usr/bin/env node
// Find the kit packages a lockfile resolves at more than one version, the
// edges that pull each stale copy, and the parent-scoped overrides that bridge
// them onto the newest copy.
//
// Usage: node stale-edges.mjs [path/to/pnpm-lock.yaml] [--json] [--own]
//
// "Newest" is the highest version of an `@effected/*` package in the
// lockfile's `packages:` section; every lower version is stale. Each snapshot
// or importer whose dependencies name a stale version is an edge, printed as
// `parent@version -> child@version`. Only an edge whose parent is a tool (not
// an `@effected/*` package, not an importer of this repository) becomes an
// override line, `"<parent>><child>": "<newest>"`, ready for the `overrides`
// block of pnpm-workspace.yaml. A kit parent is one of three kinds. A stale
// kit parent (an older copy of a package that also resolves newer) gets no
// line: bridging the edge that pulls it removes it. A current kit parent whose
// stale child is its peer gets none either: the child resolved inside a tool's
// subtree and the tool's line covers it. A current kit parent whose stale
// child is a regular dependency had its range deduped down onto the older
// copy, and nothing else covers it, so it gets its own `"<parent>><child>"`
// line. An importer edge is this repository's own range: raise it instead.
//
// A kit parent counts as current only when its version is on the range the
// installed catalog plugin assigns it, read from the public `catalogs` export
// of `node_modules/.pnpm-config/@effected/pnpm-plugin-effected` beside the
// lockfile. A parent off that range is a tool-closure copy: an old kit release
// that a published tool pinned. It gets no line, and the report follows it up
// the graph to the tools whose closure holds it. With no catalog plugin
// installed, every kit parent at one version counts as current. Reading the
// catalog imports that module, which runs its code as pnpm does on every
// command in that directory, so pass only a lockfile whose installation you
// trust.
// Each of the lockfile's documents is its own graph and is read separately.
//
// `--own` keeps only the edges this repository's own ranges reach: an importer
// edge, or a kit parent an importer reaches through kit packages alone. A split
// that lives wholly inside published tools is then counted, not listed, and
// does not fail the run.
//
// Exit codes: 0 nothing split (with `--own`, nothing this repository reaches), 1 the lockfile could not be read, 2 a split was
// found (the report and any override lines are printed), 64 a usage error.
// Dependency-free: it runs from an installed plugin.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compareVersions, parseVersion } from "./applicable.mjs";

const KIT = "@effected/";
const USAGE = [
	"usage: node stale-edges.mjs [path/to/pnpm-lock.yaml] [--json] [--own]",
	"--own reports only the splits this repository's own ranges reach, and exits 0 when there are none.",
	"It imports node_modules/.pnpm-config/@effected/pnpm-plugin-effected/index.js beside the lockfile",
	"to read its catalog, which runs that module as every pnpm command there does:",
	"pass only a lockfile whose installation you trust.",
].join("\n");

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, "$2");

/** Split `name@version(peer)(peer)` into its name and bare version; null when the version is not semver. */
export function parseKey(key) {
	const bare = unquote(key).replace(/\(.*$/, "");
	const at = bare.lastIndexOf("@");
	if (at <= 0) return null;
	const version = bareVersion(bare.slice(at + 1));
	return parseVersion(version) ? { name: bare.slice(0, at), version } : null;
}

/** A resolved version without a named-registry qualifier: `work:0.34.0` is `0.34.0`. */
const bareVersion = (version) => version.replace(/^[A-Za-z][\w-]*:(?=\d)/, "");

/**
 * One document's resolution graph: every package version in `packages:`, and
 * every edge from a snapshot or an importer to a resolved dependency.
 */
function readDocument(lines) {
	const versions = new Map();
	const edges = [];
	let section = null;
	let parent = null;
	let field = null;
	let dep = null;
	const addEdge = (child, raw, kind) => {
		const version = bareVersion(unquote(raw).replace(/\(.*$/, ""));
		if (parent && parseVersion(version))
			edges.push({ ...parent, kind, child, version, peer: parent.key?.includes(`(${child}@${version}`) ?? false });
	};
	for (const line of lines) {
		if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
		if (/^\S/.test(line)) {
			section = line.replace(/:.*$/, "");
			parent = null;
			continue;
		}
		const top = /^ {2}(\S.*?):(?:\s*\{\})?\s*$/.exec(line);
		if (top) {
			field = null;
			dep = null;
			if (section === "packages") {
				const p = parseKey(top[1]);
				if (p) versions.set(p.name, [...(versions.get(p.name) ?? []), p.version]);
			} else if (section === "snapshots") {
				const p = parseKey(top[1]);
				parent = p ? { parent: p.name, parentVersion: p.version, key: unquote(top[1]) } : null;
			} else if (section === "importers") {
				parent = { parent: unquote(top[1]), parentVersion: null };
			}
			continue;
		}
		const sub = /^ {4}(\S[^:]*):\s*$/.exec(line);
		if (sub) {
			field = sub[1];
			dep = null;
			continue;
		}
		if (/^ {4}\S/.test(line)) {
			field = null;
			continue;
		}
		const isDeps = field === "dependencies" || field === "optionalDependencies" || field === "devDependencies";
		if (!isDeps) continue;
		if (section === "snapshots") {
			const m = /^ {6}(\S.*?):\s+(\S.*)$/.exec(line);
			if (m) addEdge(unquote(m[1]), m[2], "snapshot");
		} else if (section === "importers") {
			const name = /^ {6}(\S.*?):\s*$/.exec(line);
			if (name) {
				dep = unquote(name[1]);
				continue;
			}
			const ver = /^ {8}version:\s*(.+)$/.exec(line);
			if (ver && dep !== null) addEdge(dep, ver[1], "importer");
		}
	}
	return { versions, edges };
}

/**
 * Whether `version` is on a catalog `spec`: `^X.Y.Z`, `~X.Y.Z` or an exact
 * `X.Y.Z`. A spec of any other shape cannot be read, so it counts as on.
 */
export function onCatalog(version, spec) {
	const m = /^([~^]?)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(String(spec ?? "").trim());
	if (!m || !parseVersion(version)) return true;
	const [op, floor] = [m[1], m[2]];
	if (op === "") return compareVersions(version, floor) === 0;
	if (compareVersions(version, floor) < 0) return false;
	const a = parseVersion(version).core;
	const b = parseVersion(floor).core;
	const fixed = op === "~" ? 2 : b[0] !== 0 ? 1 : b[1] !== 0 ? 2 : 3;
	return a.slice(0, fixed).every((n, i) => n === b[i]);
}

/** The `effected` catalog the installed catalog plugin assigns, or undefined when none is installed. */
export async function installedCatalog(root) {
	const file = join(root, "node_modules", ".pnpm-config", "@effected", "pnpm-plugin-effected", "index.js");
	if (!existsSync(file)) return undefined;
	const { catalogs } = await import(pathToFileURL(file).href);
	const effected = catalogs?.get?.("effected");
	return effected instanceof Map ? effected : undefined;
}

/** The non-kit packages (tools) and importers whose closure holds `name@version`, found by walking up its parents. */
function owners(edges, name, version) {
	const found = new Set();
	const seen = new Set();
	const queue = [`${name}@${version}`];
	while (queue.length > 0) {
		const at = queue.shift();
		if (seen.has(at)) continue;
		seen.add(at);
		for (const e of edges) {
			if (`${e.child}@${e.version}` !== at) continue;
			if (e.kind === "importer") found.add("this repository");
			else if (!e.parent.startsWith(KIT)) found.add(e.parent);
			else queue.push(`${e.parent}@${e.parentVersion}`);
		}
	}
	return [...found].sort();
}

/** Whether this repository's own ranges reach an edge: it is an importer's, or its kit parent is held by an importer. */
function reachedByRepository(edges, edge) {
	if (edge.kind === "importer") return true;
	return edge.parent.startsWith(KIT) && owners(edges, edge.parent, edge.parentVersion).includes("this repository");
}

/** The split kit packages, their stale edges, and the override lines that bridge them. */
export function staleEdges(text, catalog, { own = false } = {}) {
	const documents = text
		.split(/^---\s*$/m)
		.map((doc) => readDocument(doc.split(/\r?\n/)))
		.filter((doc) => doc.versions.size > 0);
	const kit = new Set();
	const split = [];
	const edges = [];
	const overrides = {};
	for (const doc of documents) {
		const newest = new Map();
		for (const [name, list] of doc.versions) {
			if (!name.startsWith(KIT)) continue;
			kit.add(name);
			const sorted = [...new Set(list)].sort(compareVersions);
			if (sorted.length < 2) continue;
			const top = sorted.at(-1);
			newest.set(name, { newest: top, stale: new Set(sorted.slice(0, -1)) });
			split.push({ name, newest: top, stale: sorted.slice(0, -1) });
		}
		const seen = new Set();
		for (const edge of doc.edges) {
			const hit = newest.get(edge.child);
			if (!hit?.stale.has(edge.version)) continue;
			const kind =
				edge.kind === "importer"
					? "importer"
					: !edge.parent.startsWith(KIT)
						? "tool"
						: newest.get(edge.parent)?.stale.has(edge.parentVersion)
							? "kit-stale"
							: edge.peer
								? "kit"
								: "kit-deduped";
			const id = `${edge.parent}@${edge.parentVersion}>${edge.child}@${edge.version}`;
			if (seen.has(id)) continue;
			seen.add(id);
			if (own && !reachedByRepository(doc.edges, edge)) continue;
			const spec = catalog?.get(edge.parent);
			const offCatalog = kind === "kit-deduped" && spec !== undefined && !onCatalog(edge.parentVersion, spec);
			edges.push({
				parent: edge.parent,
				parentVersion: edge.parentVersion,
				child: edge.child,
				version: edge.version,
				kind: offCatalog ? "kit-closure" : kind,
				...(offCatalog ? { catalog: spec, owners: owners(doc.edges, edge.parent, edge.parentVersion) } : {}),
			});
			if (offCatalog) continue;
			if (kind === "tool" || kind === "kit-deduped") overrides[`${edge.parent}>${edge.child}`] = hit.newest;
		}
	}
	if (!own) return { kit: kit.size, split, edges, overrides };
	const reached = new Set(edges.map((e) => e.child));
	return {
		kit: kit.size,
		split: split.filter((s) => reached.has(s.name)),
		edges,
		overrides,
		toolsOnly: [...new Set(split.filter((s) => !reached.has(s.name)).map((s) => s.name))].sort(),
	};
}

/**
 * The note on a tool-closure copy: whose closure holds it, and no override
 * advice. When this repository's own range reaches it, its code loads the old
 * copy too, so the note says to raise that range whether or not a tool holds it.
 */
function closureNote(e) {
	const off = `tool-closure copy, off the catalog's ${e.catalog}`;
	const tools = e.owners.filter((o) => o !== "this repository");
	const whose = tools.length === 0 ? "a tool's closure" : `${tools.map((t) => `${t}'s`).join(" and ")} closure`;
	if (e.owners.includes("this repository")) {
		const raise = `${off}; this repository's own range pulls it: raise it`;
		return tools.length === 0 ? raise : `${raise}; it is also inside ${whose}`;
	}
	return `${off}; inside ${whose}; harmless unless the tool fails to load`;
}

function render(report) {
	const out = [];
	const toolsOnly = report.toolsOnly ?? [];
	if (toolsOnly.length > 0)
		out.push(
			`stale-edges: ${toolsOnly.length} split only inside published tools' closures: ${toolsOnly.join(", ")} (harmless unless a tool fails to load; run without --own for their edges)`,
		);
	if (report.toolsOnly !== undefined && report.split.length === 0) {
		out.push(`stale-edges: ${report.kit} kit packages, no split this repository's own ranges reach`);
		return out.join("\n");
	}
	if (report.split.length === 0) {
		out.push(`stale-edges: ${report.kit} kit packages, none at more than one version`);
		return out.join("\n");
	}
	out.push(`stale-edges: ${report.split.length} of ${report.kit} kit packages resolve at more than one version`);
	for (const s of report.split) out.push(`  ${s.name} ${s.newest} (stale: ${s.stale.join(", ")})`);
	out.push("edges to a stale version:");
	for (const e of report.edges) {
		const from = e.kind === "importer" ? `${e.parent} (importer)` : `${e.parent}@${e.parentVersion}`;
		const note =
			e.kind === "kit"
				? "  (kit parent: a tool override covers it only through a peer; inspect it)"
				: e.kind === "kit-deduped"
					? "  (current kit parent: its range deduped down onto the stale copy; override it)"
					: e.kind === "kit-stale"
						? "  (stale kit parent: bridging the edge that pulls it removes it)"
						: e.kind === "kit-closure"
							? `  (${closureNote(e)})`
							: e.kind === "importer"
								? "  (raise this repository's range)"
								: "";
		out.push(`  ${from} -> ${e.child}@${e.version}${note}`);
	}
	const lines = Object.entries(report.overrides);
	if (lines.length === 0) out.push("overrides: none (no tool or deduped kit parent)");
	else {
		out.push("overrides:");
		for (const [key, version] of lines) out.push(`  "${key}": "${version}"`);
	}
	return out.join("\n");
}

async function main(argv) {
	let json = false;
	let own = false;
	let file = null;
	for (const arg of argv) {
		if (arg === "--json") json = true;
		else if (arg === "--own") own = true;
		else if (arg === "--help" || arg === "-h") {
			process.stdout.write(`${USAGE}\n`);
			return 0;
		} else if (arg.startsWith("-")) {
			process.stderr.write(`stale-edges: unknown argument ${arg}\n${USAGE}\n`);
			return 64;
		} else if (file !== null) {
			process.stderr.write(`stale-edges: one lockfile only\n${USAGE}\n`);
			return 64;
		} else file = arg;
	}
	file ??= "pnpm-lock.yaml";
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (err) {
		process.stderr.write(`stale-edges: cannot read ${file}: ${err.message}\n`);
		return 1;
	}
	let catalog;
	try {
		catalog = await installedCatalog(dirname(resolve(file)));
	} catch (err) {
		process.stderr.write(`stale-edges: cannot read the installed catalog plugin: ${err.message}\n`);
	}
	const report = staleEdges(text, catalog, { own });
	process.stdout.write(`${json ? JSON.stringify(report, null, 2) : render(report)}\n`);
	return report.split.length === 0 ? 0 : 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	process.exitCode = await main(process.argv.slice(2));
}
