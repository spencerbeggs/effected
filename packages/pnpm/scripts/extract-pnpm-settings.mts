// Extracts a pnpm major's settings inventory from pnpm source into
// __test__/fixtures/pnpm-<major>-settings.json. Never shipped: it exists so the
// fixtures the coverage tests read can be re-derived. From the package directory:
//
//   node scripts/extract-pnpm-settings.mts                     pnpm 12, from .repos/pnpm
//   node scripts/extract-pnpm-settings.mts --source <checkout>  the major that checkout is
//
// `--check` writes nothing and exits 1 when the committed fixture differs from a
// fresh extraction. The method, and why each source answers what it answers, is in
// __test__/fixtures/pnpm-settings.README.md.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const PACKAGE = resolve(fileURLToPath(new URL("..", import.meta.url)));
const { values: flags } = parseArgs({ options: { check: { type: "boolean" }, source: { type: "string" } } });
const PNPM = join(resolve(flags.source ?? resolve(PACKAGE, "../../.repos/pnpm")), "pnpm");
const CONFIG = join(PNPM, "crates/config/src");
const DOCS = join(PNPM, "docs/settings");

const read = (path: string): string => readFileSync(path, "utf8");

/** The version the source declares, so a fixture cannot name one it was not extracted from. */
const VERSION = (JSON.parse(read(join(PNPM, "npm/pnpm/package.json"))) as { readonly version: string }).version;
const MAJOR = VERSION.split(".")[0] ?? "";
const FIXTURE = join(PACKAGE, `__test__/fixtures/pnpm-${MAJOR}-settings.json`);

const camel = (snake: string): string => snake.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const kebabToCamel = (kebab: string): string => kebab.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** The body of `pub struct <name> { ... }`, its closing brace at column 0. */
const structBody = (text: string, name: string): string => {
	const start = text.indexOf(`pub struct ${name} {`);
	if (start === -1) throw new Error(`struct ${name} not found`);
	const end = text.indexOf("\n}\n", start);
	return text.slice(start, end);
};

interface Field {
	readonly name: string;
	readonly rustType: string;
	readonly triState: boolean;
}

/** A struct body's lines, with a field type that wraps over several lines joined onto the line that opens it. */
const unwrapped = (body: string): ReadonlyArray<string> => {
	const lines: Array<string> = [];
	let open: string | undefined;
	for (const line of body.split("\n")) {
		const joined: string = open === undefined ? line : `${open}${open.endsWith("<") ? "" : " "}${line.trim()}`;
		const depth = joined.split("<").length - joined.split(">").length;
		if (/^\s*pub \w+:/.test(joined) && (depth !== 0 || !joined.trimEnd().endsWith(","))) {
			open = joined.trimEnd();
			continue;
		}
		open = undefined;
		lines.push(joined.replace(/,\s*>/g, ">"));
	}
	return lines;
};

/** The serde-visible fields of a struct: `pub <snake>: <type>,`, honouring `rename` and `skip`. */
const fieldsOf = (body: string): ReadonlyArray<Field> => {
	const fields: Array<Field> = [];
	let rename: string | undefined;
	let skip = false;
	let triState = false;
	for (const line of unwrapped(body)) {
		const attribute = line.match(/^\s*#\[serde\((.*)\)\]/);
		if (attribute !== null) {
			const args = attribute[1] ?? "";
			const renamed = args.match(/rename = "([^"]+)"/);
			if (renamed !== null) rename = renamed[1];
			if (/\bskip\b/.test(args)) skip = true;
			if (args.includes("deserialize_double_option")) triState = true;
			continue;
		}
		const field = line.match(/^\s*pub (\w+): (.+),\s*$/);
		if (field !== null) {
			if (!skip) fields.push({ name: rename ?? camel(field[1] ?? ""), rustType: field[2] ?? "", triState });
			rename = undefined;
			skip = false;
			triState = false;
		}
	}
	return fields;
};

/**
 * The fields the global config.yaml clears: the field lists of the named groups
 * in the `define_workspace_only_groups! { <fn> { <field>, ... } ... }`
 * invocation, which generates each `<fn>` as `self.<field> = None;` lines.
 */
const clearedFields = (text: string, groups: ReadonlyArray<string>): Set<string> => {
	const start = text.indexOf("define_workspace_only_groups! {");
	if (start === -1) throw new Error("define_workspace_only_groups! invocation not found");
	const invocation = text.slice(start, text.indexOf("\n}\n", start)).replace(/\/\/.*$/gm, "");
	const cleared = new Set<string>();
	for (const group of groups) {
		const body = invocation.match(new RegExp(`\\b${group}\\s*\\{([^}]*)\\}`))?.[1];
		if (body === undefined) throw new Error(`group ${group} not found`);
		for (const match of body.matchAll(/\b([a-z_][a-z0-9_]*)\b/g)) cleared.add(camel(match[1] ?? ""));
	}
	return cleared;
};

/** A `const NAME: &[&str] = &[ ... ];` string list. */
const stringList = (text: string, name: string): ReadonlyArray<string> => {
	const start = text.indexOf(`const ${name}:`);
	if (start === -1) throw new Error(`const ${name} not found`);
	const end = text.indexOf("];", start);
	return [...text.slice(start, end).matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
};

// --- the settings structs -------------------------------------------------

const settingsRs = read(join(CONFIG, "workspace_yaml/settings.rs"));
const machineRs = read(join(CONFIG, "workspace_yaml/machine.rs"));
const workspaceFields = fieldsOf(structBody(settingsRs, "WorkspaceSettings"));
const machineFields = fieldsOf(structBody(machineRs, "MachineSettings"));

// --- where each is read ---------------------------------------------------

const scopeRs = read(join(CONFIG, "workspace_yaml/workspace_scope.rs"));
const globalCleared = clearedFields(scopeRs, [
	"clear_workspace_project_fields",
	"clear_workspace_layout_fields",
	"clear_workspace_resolution_fields",
	"clear_workspace_hooks_fields",
]);

const refusedRs = read(join(CONFIG, "refused_keys.rs"));
const projectRefused = new Set(stringList(refusedRs, "PROJECT_MANIFEST_SKIPPED_KEYS"));

// A field a committed file may not set at all: `reject_committed_<field>` fails
// the load of a `pnpm-workspace.yaml` (or an included file) that sets it, as
// `editor` does, since it names the program `pnpm edit` runs.
const validationRs = read(join(CONFIG, "workspace_yaml/validation.rs"));
const workspaceRejected = new Set<string>();
for (const match of validationRs.matchAll(/fn reject_committed_\w+\([^)]*\)[^{]*\{([\s\S]*?)\n {4}\}\n/g))
	for (const field of (match[1] ?? "").matchAll(/self\.(\w+)/g)) workspaceRejected.add(camel(field[1] ?? ""));
if (workspaceRejected.size === 0) throw new Error("no reject_committed_* field in validation.rs");

const envSources = [read(join(CONFIG, "env_overlay.rs")), read(join(CONFIG, "env_overlay/resolution.rs"))].join("\n");
/**
 * How pnpm 12 parses each setting's `PNPM_CONFIG_*` value, keyed by setting:
 * `json` (`json_field!`, `tri_array_field!`: a JSON document, ignored when it
 * does not parse), `text` (`string_field!`, `tri_string_field!` and the direct
 * string assignments: the value as written), `jsonOrText` (`enum_field!`: JSON,
 * else the value as a JSON string), `flag` (`verifyDepsBeforeRun`: presence
 * sets it, an unrecognized value reads as `true`), `subkeys` (a section read
 * from one variable per key, `NODE_PACKAGE_MAP_MODE`, `MACOS_BACKUP_*`).
 */
type EnvFormat = "json" | "text" | "jsonOrText" | "flag" | "subkeys";
const MACRO_FORMATS: Readonly<Record<string, EnvFormat>> = {
	json_field: "json",
	tri_array_field: "json",
	string_field: "text",
	string_field_allow_empty: "text",
	tri_string_field: "text",
	enum_field: "jsonOrText",
};
const envFormats = new Map<string, EnvFormat>();
const setFormat = (field: string, format: EnvFormat): void => {
	const name = camel(field);
	const known = envFormats.get(name);
	if (known !== undefined && known !== format) throw new Error(`${name}: env format ${known} and ${format}`);
	envFormats.set(name, format);
};
for (const match of envSources.matchAll(/(\w+)!\(\s*(\w+),\s*reader,\s*(\w+),\s*"\w+"/g)) {
	const [, macro = "", target = "", field = ""] = match;
	const format = MACRO_FORMATS[macro];
	if (format === undefined) throw new Error(`unknown env macro ${macro}`);
	// A macro over a section (`json_field!(skills, reader, dirs, "SKILLS_DIRS")`) reads one of its keys.
	if (target === "settings") setFormat(field, format);
	else setFormat(target, "subkeys");
}
// The fields read outside the macros, by direct assignment from a `reader.value*` call.
for (const match of envSources.matchAll(/settings\.(\w+)\s*=\s*([^;]+);/g)) {
	const [, field = "", expression = ""] = match;
	if (!/reader\.value|serde_json::Value::String|Some\(save_prefix\)|if s\.is_empty/.test(expression)) continue;
	setFormat(field, expression.includes("VerifyDepsBeforeRun") ? "flag" : "text");
}
for (const match of envSources.matchAll(/(?:settings|self)\.(\w+)\.get_or_insert_default\(\)/g))
	setFormat(match[1] ?? "", "subkeys");

const iniRs = read(join(CONFIG, "npmrc_auth/ini.rs"));
const networkKeys = iniRs.slice(iniRs.indexOf("fn apply_network_key"), iniRs.indexOf("fn apply_ssl_key"));
const npmrcFields = new Set<string>(["registry"]);
for (const match of networkKeys.matchAll(/"([a-z-]+)"(?: \| "([a-z-]+)")? =>/g)) {
	for (const kebab of [match[1], match[2]]) if (kebab !== undefined) npmrcFields.add(kebabToCamel(kebab));
}

const knownRs = read(join(CONFIG, "known_settings.rs"));
const inert = [...stringList(knownRs, "UNTYPED_WORKSPACE_SETTING_KEYS")].sort();

/**
 * The settings pnpm reports with advice: `DEPRECATED_SETTINGS`, still read, on
 * a major that deprecates them, or `REMOVED_SETTINGS`, no longer read, on the
 * one that dropped them. An advice is a string, a raw string, or a constant.
 */
const advised = (name: string): ReadonlyArray<{ readonly name: string; readonly advice: string }> => {
	const start = knownRs.indexOf(`const ${name}:`);
	if (start === -1) return [];
	const body = knownRs.slice(start, knownRs.indexOf("\n];", start));
	const list = [...body.matchAll(/\(\s*"(\w+)",\s*(?:r#"([\s\S]*?)"#|"([^"]*)"|([A-Z_]+)),?\s*\)/g)].map((match) => {
		const constant = match[4];
		const advice =
			constant === undefined
				? (match[2] ?? match[3])
				: knownRs.match(new RegExp(`const ${constant}: &str =\\s*r#"([\\s\\S]*?)"#;`))?.[1];
		if (advice === undefined) throw new Error(`${name}: no advice for ${match[1]}`);
		return { name: match[1] ?? "", advice };
	});
	// Every tuple opens with a quoted name: a form the pattern above misses must fail, not vanish.
	const tuples = [...body.matchAll(/\(\s*"\w+",/g)].length;
	if (list.length !== tuples || tuples === 0) throw new Error(`${name}: read ${list.length} of ${tuples}`);
	return list;
};
const deprecated = advised("DEPRECATED_SETTINGS");
const removed = advised("REMOVED_SETTINGS");
if (deprecated.length + removed.length === 0) throw new Error("neither DEPRECATED_SETTINGS nor REMOVED_SETTINGS found");

const otherVersions = [...knownRs.matchAll(/\("(\w+)", "(pnpm v\d+)"\)/g)].map((match) => ({
	name: match[1] ?? "",
	version: match[2] ?? "",
}));

// --- the docs -------------------------------------------------------------

interface DocEntry {
	readonly page: string;
	readonly anchor: string;
	readonly heading: string;
	/** Documented only by dotted sub-headings (`lockfile.format`), never a heading of its own. */
	readonly dotted?: true;
	readonly default?: string;
	readonly type?: string;
}

const slug = (heading: string): string => {
	const explicit = heading.match(/\{#([^}]+)\}\s*$/);
	if (explicit !== null) return explicit[1] ?? "";
	return heading
		.replace(/`/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9 _-]/g, "")
		.trim()
		.replace(/\s+/g, "-");
};

const docs = new Map<string, DocEntry>();
const docPages = readdirSync(DOCS).filter((file) => /\.mdx?$/.test(file));
for (const file of docPages.sort()) {
	const text = read(join(DOCS, file));
	const id = text.match(/^id:\s*(\S+)/m)?.[1];
	// A partial (`_catalogMode.mdx`) renders inside the page that imports it.
	const page =
		id ??
		docPages
			.map((f) => [f, read(join(DOCS, f))] as const)
			.find(([, t]) => t.includes(`./${file}'`))?.[1]
			.match(/^id:\s*(\S+)/m)?.[1];
	// Docusaurus suffixes a repeated heading id on one page: `-1`, `-2`, ...
	const seen = new Map<string, number>();
	const uniqueSlug = (heading: string): string => {
		const base = slug(heading);
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		return count === 0 ? base : `${base}-${count}`;
	};
	const sections = text.split(/^### /m).slice(1);
	for (const whole of sections) {
		const heading = (whole.split("\n")[0] ?? "").trim();
		const anchor = uniqueSlug(heading);
		// The heading's own bullets, not those of its `####` sub-sections.
		const section = whole.split(/^#### /m)[0] ?? whole;
		// CLI flags (`--cpu=<name>`) are command options, not settings.
		if (heading.startsWith("--")) continue;
		const name = heading
			.replace(/^\[no-\]/, "")
			.replace(/\{#[^}]+\}$/, "")
			.trim();
		// A heading with a space in it (`Named registries`) titles a section, not a setting.
		if (/\s/.test(name)) continue;
		const top = name.split(".")[0] ?? name;
		const defaultText = section.match(/^\* Default: (.+)$/m)?.[1]?.trim();
		const typeText = section.match(/^\* Type: (.+)$/m)?.[1]?.trim();
		if (name !== top) {
			// A dotted sub-key (`lockfile.format`) documents a part of its parent.
			if (!docs.has(top)) docs.set(top, { page: page ?? "", anchor, heading, dotted: true });
			continue;
		}
		docs.set(top, {
			page: page ?? "",
			anchor,
			heading,
			...(defaultText === undefined ? {} : { default: defaultText }),
			...(typeText === undefined ? {} : { type: typeText }),
		});
	}
}

// --- settings documented outside docs/settings ----------------------------

/**
 * Where pnpm's docs describe a setting that has no heading under
 * `docs/settings/`, as a docs-root-relative anchor (`workspaces#failifnomatch`).
 * First found wins, in the order the sources are read below.
 */
const elsewhere = new Map<string, string>();
const offer = (name: string, anchor: string): void => {
	if (!elsewhere.has(name)) elsewhere.set(name, anchor);
};

// `docs/settings.md`: its own `## packages` and `## packageConfigs` sections, then
// the index's links, which name where pnpm documents the "Workspace settings" and
// the "Settings documented elsewhere" (`[publishBranch](./cli/publish.md#publishbranch)`).
const settingsIndex = read(join(PNPM, "docs/settings.md"));
for (const match of settingsIndex.matchAll(/^## (\w+)$/gm)) offer(match[1] ?? "", `settings#${slug(match[1] ?? "")}`);
for (const match of settingsIndex.matchAll(/\[([^\][]+)\]\(\.\/([^)#]+)\.mdx?#([^)]+)\)/g)) {
	const [, label = "", path = "", fragment = ""] = match;
	// `initAuthorName / initAuthorEmail / initAuthorUrl` names three; `audit.level` documents `audit`.
	for (const part of label.replace(/`/g, "").split(" / "))
		offer(part.split(".")[0]?.trim() ?? "", `${path}#${fragment}`);
}

interface Heading {
	readonly text: string;
	readonly id: string;
}

/** A page's `##`–`######` headings outside its code fences, each with the id Docusaurus gives it. */
const headingsOf = (text: string): ReadonlyArray<Heading> => {
	const headings: Array<Heading> = [];
	// Docusaurus suffixes a repeated heading id on one page, at any level: `-1`, `-2`, ...
	const seen = new Map<string, number>();
	let fenced = false;
	for (const line of text.split("\n")) {
		if (/^\s*(```|~~~)/.test(line)) {
			fenced = !fenced;
			continue;
		}
		const match = fenced ? null : line.match(/^#{2,6} (.+?)\s*$/);
		if (match === null) continue;
		const heading = match[1] ?? "";
		const base = slug(heading);
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		headings.push({ text: heading, id: count === 0 ? base : `${base}-${count}` });
	}
	return headings;
};

/**
 * Pages whose headings name the fields of another document or another pnpm
 * major, which share a setting's spelling without documenting it: the
 * lockfile's `catalogs` and `packages`, package.json's fields, and the pnpm 11
 * migration guide's settings.
 */
const FOREIGN_PAGES = new Set(["lockfile-format", "package_json", "migration-v11"]);

interface Page {
	/** The docs-root-relative path without its extension: the anchor's page. */
	readonly page: string;
	readonly file: string;
}

/** Every vendored docs page outside `docs/settings`. */
const otherPages = (dir: string, prefix = ""): ReadonlyArray<Page> =>
	readdirSync(join(dir, prefix), { withFileTypes: true })
		.flatMap((entry): ReadonlyArray<Page> => {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) return path === "settings" ? [] : otherPages(dir, path);
			// A `_partial.mdx` renders inside the page that imports it, under that page's path.
			return /\.mdx?$/.test(entry.name) && !entry.name.startsWith("_") && path !== "settings.md"
				? [{ page: path.replace(/\.mdx?$/, ""), file: join(dir, path) }]
				: [];
		})
		.sort((a, b) => a.page.localeCompare(b.page));

// The headings of every other vendored page that name a setting (`npmrc#_auth`,
// `config-includes#bootconfig`, `cli/patch#allowunusedpatches`). Only a heading
// named for the setting counts: a `--flag` heading, a dotted part
// (`catalog.defaultSaveTarget`) or a hook (`hooks.updateConfig(...)`) does not.
for (const { page, file } of otherPages(join(PNPM, "docs")).filter(({ page }) => !FOREIGN_PAGES.has(page))) {
	for (const heading of headingsOf(read(file))) {
		const label = heading.text
			.replace(/`/g, "")
			.replace(/\{#[^}]+\}$/, "")
			.trim();
		for (const part of label.split(" / ")) {
			const name = part.replace(/^\[no-\]/, "").trim();
			if (/^\w+$/.test(name)) offer(name, `${page}#${heading.id}`);
		}
	}
}

/**
 * Settings whose defining section on a vendored page carries a heading not
 * named for them: `catalog` is the default catalog and `catalogs` the named
 * ones, each defined in `catalogs.md`. It outranks a dotted sub-heading
 * (`catalog.defaultSaveTarget`), which documents only a part. The extraction
 * fails when the heading is gone from the vendored page, or when the setting
 * gains a heading of its own.
 */
const DEFINED_UNDER: Readonly<Record<string, string>> = {
	catalog: "catalogs#default-catalog",
	catalogs: "catalogs#named-catalogs",
};

// --- the inventory --------------------------------------------------------

interface Setting {
	name: string;
	source: "WorkspaceSettings" | "MachineSettings" | "docs";
	rustType?: string;
	triState?: boolean;
	locations: Array<"workspace" | "npmrc" | "global" | "env">;
	envFormat?: EnvFormat;
	documented: boolean;
	anchor: string;
	docsDefault?: string;
	docsType?: string;
}

// `_auth` is a field so the global file's structured credentials parse, but
// `apply_to` never reads it from a project file (its doc comment in settings.rs).
const GLOBAL_ONLY_WORKSPACE_FIELDS = new Set(["_auth"]);

const settings = new Map<string, Setting>();
const add = (field: Field, source: Setting["source"], locations: Setting["locations"]): void => {
	if (inert.includes(field.name)) return;
	settings.set(field.name, {
		name: field.name,
		source,
		rustType: field.rustType,
		...(field.triState ? { triState: true } : {}),
		locations,
		...(envFormats.has(field.name) ? { envFormat: envFormats.get(field.name) } : {}),
		documented: false,
		anchor: "",
	});
};
for (const field of workspaceFields) {
	const locations: Setting["locations"] = [];
	if (
		!projectRefused.has(field.name) &&
		!workspaceRejected.has(field.name) &&
		!GLOBAL_ONLY_WORKSPACE_FIELDS.has(field.name)
	)
		locations.push("workspace");
	if (npmrcFields.has(field.name)) locations.push("npmrc");
	if (!globalCleared.has(field.name)) locations.push("global");
	if (envFormats.has(field.name)) locations.push("env");
	add(field, "WorkspaceSettings", locations);
}
for (const field of machineFields) {
	const locations: Setting["locations"] = ["global"];
	if (envFormats.has(field.name)) locations.push("env");
	add(field, "MachineSettings", locations);
}
for (const [name, entry] of docs) {
	const known = settings.get(name);
	const docFacts = {
		documented: true,
		anchor: `settings/${entry.page}#${entry.anchor}`,
		...(entry.default === undefined ? {} : { docsDefault: entry.default }),
		...(entry.type === undefined ? {} : { docsType: entry.type }),
	};
	if (known !== undefined) Object.assign(known, docFacts);
	// A documented setting no settings struct carries: pnpm 12 reads it from no source.
	else settings.set(name, { name, source: "docs", locations: [], ...docFacts });
}
for (const setting of settings.values()) {
	if (setting.anchor !== "") continue;
	const anchor = elsewhere.get(setting.name);
	if (anchor === undefined) continue;
	setting.documented = true;
	setting.anchor = anchor;
}
for (const [name, anchor] of Object.entries(DEFINED_UNDER)) {
	const setting = settings.get(name);
	if (setting === undefined) throw new Error(`DEFINED_UNDER names no setting: ${name}`);
	if (setting.anchor !== "" && docs.get(name)?.dotted !== true)
		throw new Error(`DEFINED_UNDER ${name} has a heading of its own: ${setting.anchor}`);
	const [page = "", id = ""] = anchor.split("#");
	const file = join(PNPM, "docs", `${page}.md`);
	if (!existsSync(file) || !headingsOf(read(file)).some((heading) => heading.id === id))
		throw new Error(`DEFINED_UNDER ${name}: no heading #${id} on the vendored docs/${page}.md`);
	setting.documented = true;
	setting.anchor = anchor;
}

const fixture = {
	pnpm: VERSION,
	tag: `v${VERSION}`,
	settings: [...settings.values()].sort((a, b) => a.name.localeCompare(b.name)),
	inert,
	otherVersions,
	deprecated,
	removed,
};

const text = `${JSON.stringify(fixture, null, "\t")}\n`;
if (process.argv.includes("--check")) {
	if (read(FIXTURE) !== text) {
		console.error("the committed fixture differs from a fresh extraction");
		process.exit(1);
	}
	console.log(`fixture current: ${fixture.settings.length} settings`);
} else {
	writeFileSync(FIXTURE, text);
	console.log(`wrote ${fixture.settings.length} settings, ${inert.length} inert`);
}
