// generate-constructs.mts — renders the construct index (effected#188):
// one markdown table per kit package, from the build-emitted api-extractor
// doc models joined with construct-annotations.json. Deterministic: same
// inputs, byte-identical output; construct-index-repo.bats diffs a regeneration
// against the committed files.
//
// Usage:
//   node plugin/scripts/generate-constructs.mts generate [--only PKG,...] [--packages DIR] [--out DIR] [--annotations FILE]
//   node plugin/scripts/generate-constructs.mts check    [--only PKG,...] [--packages DIR] [--annotations FILE] [--require-intent]
//
// --only confines a run to the named packages (directory names or npm names,
// comma-separated): generate reads and rewrites only their tables, leaving
// every other committed table byte-identical; check validates only their
// annotations (plus the doc models their `implements` links point into).
// Without it, every package is read — so every package's model must be
// current (effected#839).
//
// check also fails, exit 1, on each export name that two or more of the
// packages it read export, as a value or as a type, and that ALLOWED_DUPLICATES
// does not cover. It names each package's kinds. Only a run without --only
// reads every package, so only that run sees the whole kit.
//
// A module exported as a namespace (`export * as Git from "./Git.js"`) has a row,
// and each of its members has one named `Git.layer` after it. So does a declared
// namespace that holds a value; one of types alone is a single row. An
// annotation key and an `implements` target take that dotted name.
//
// Exit codes: 0 ok; 1 annotation problems (stale entries, a purpose given to
// anything but a namespace, or --require-intent unmet: a value with no intent, or
// a namespace whose members have rows, or such a member, with no purpose), a duplicate export name or a usage error; 2 missing
// doc models ("build first"); 3 stale doc models (a package's src/ is newer than
// its model). A check that exits 2 or 3 has named every such package and still
// reported the others' annotation problems.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VALUE_KINDS = new Set(["Class", "Variable", "Function", "Enum"]);
// The kinds the duplicate-name check compares, beside a namespace whose
// members have rows: a type collides with a value, or with another type, in the
// same import list.
const DUPLICATE_KINDS = new Set([...VALUE_KINDS, "Interface", "TypeAlias"]);
const KIND_ORDER = ["Class", "Variable", "Function", "Enum", "Namespace", "Interface", "TypeAlias"];

// Export names two or more packages are meant to share. An entry covers exactly
// the packages (directory names) it lists, so a further package taking the name
// is reported again.
interface AllowedDuplicate {
	readonly packages: readonly string[];
	readonly reason: string;
}

const shared = (names: readonly string[], packages: readonly string[], reason: string) =>
	names.map((name): [string, AllowedDuplicate] => [name, { packages, reason }]);

const ALLOWED_DUPLICATES: Readonly<Record<string, AllowedDuplicate>> = Object.fromEntries([
	...shared(
		[
			"AnnotationEdit",
			"CatalogEntry",
			"CatalogInput",
			"CatalogLintFinding",
			"CatalogUrls",
			"ChangeAction",
			"ChangeDecision",
			"ChangeRules",
			"ChangeRulesInput",
			"CustomHostedSchemaInput",
			"DriftOptions",
			"DriftPolicy",
			"DriftPreset",
			"DriftTolerance",
			"DriftVerdict",
			"FileNameOptions",
			"FrozenVersion",
			"GitHubHostedSchemaInput",
			"HostedSchema",
			"HostedSchemaVersionsInput",
			"InvalidSchemaVersionError",
			"KeywordFamilies",
			"KeywordFamily",
			"OnDrift",
			"ResolvedSchema",
			"SCHEMASTORE_CATALOG_BASE",
			"SCHEMASTORE_ID_BASE",
			"SchemaChange",
			"SchemaEntryInput",
			"SchemaLayout",
			"SchemaTarget",
			"SchemaVersion",
			"SchemaVersioning",
			"SchemastoreConfig",
			"SchemastoreConfigInput",
			"SchemastoreVersion",
			"WriteChange",
		],
		["plugin", "schemastore"],
		"the carrier re-exports the schemastore config authoring surface (okf/modules/plugin.md)",
	),
	...shared(
		[
			"InstanceFinding",
			"InstanceValidator",
			"InstanceValidatorError",
			"InstanceValidatorOptions",
			"InstanceValidatorShape",
		],
		["plugin", "schemastore"],
		"the carrier's ./testing/schema entry re-exports the validator contract (okf/modules/plugin.md)",
	),
	...shared(
		["AjvInstanceValidator"],
		["engine", "plugin"],
		"the carrier's ./testing/schema entry re-exports the engine's validator (okf/modules/plugin.md)",
	),
	...shared(
		["Person"],
		["package-json", "schema-org"],
		"each mirrors an outside vocabulary, npm's people field and schema.org's Person; their Schema identifiers differ",
	),
	...shared(
		["CommandError"],
		["cli", "commands"],
		"the tool's union of what its own commands fail with, and the module of the errors a subprocess run fails with",
	),
	...shared(["main"], ["cli", "mcp"], "each front end's ./main entry exports its own bin's program"),
	...shared(
		["MainOptions"],
		["cli", "mcp"],
		"each front end's ./main takes its own bin's options, beside the main it exports",
	),
	...shared(
		["SyncFileSystem", "SyncPath"],
		["tsconfig-json", "workspaces"],
		"a structural port the caller supplies from node:fs or node:path; each package declares only the members it calls, so neither depends on the other",
	),
]);

interface ApiMember {
	readonly kind: string;
	readonly name: string;
	readonly canonicalReference?: string;
	readonly docComment?: string;
	readonly excerptTokens?: readonly unknown[];
	readonly members?: readonly ApiMember[];
}

interface Annotation {
	// Absent on a namespace's member that is annotated only for its `implements`.
	readonly intent?: string;
	readonly implements?: string;
	// Read for a namespace whose module and export carry no comment, and for nothing else.
	readonly purpose?: string;
}

interface Row {
	readonly name: string;
	readonly kinds: readonly string[];
	readonly purpose: string;
	// A value: it needs an intent, unless it is a namespace's member.
	readonly required: boolean;
	// A namespace whose members have rows. It and they need a purpose.
	readonly listed: boolean;
	// A namespace's member, found by its namespace's intent.
	readonly member: boolean;
	// Set only when this name appears exclusively in non-root entry points —
	// the derived qualifier rendered as the first intent-cell part.
	readonly fromEntry?: string;
}

interface Pkg {
	readonly dir: string;
	readonly name: string;
	readonly srcDir: string;
	readonly modelPath: string;
	readonly exports: Readonly<Record<string, unknown>>;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const parseArgs = (argv: readonly string[]) => {
	const [command, ...rest] = argv;
	const flags = new Map<string, string | boolean>();
	for (let i = 0; i < rest.length; i++) {
		const arg = rest[i];
		if (!arg.startsWith("--")) continue;
		const next = rest[i + 1];
		if (next !== undefined && !next.startsWith("--")) {
			flags.set(arg.slice(2), next);
			i++;
		} else {
			flags.set(arg.slice(2), true);
		}
	}
	return { command, flags };
};

// A bin-only package (exports map with nothing but "./package.json") has no
// import surface, so `emitDts: false` leaves it with no doc model to ever
// join against — exclude it from enumeration rather than reporting it as a
// perpetually missing build.
const isBinOnly = (manifest: { exports?: Record<string, unknown> }): boolean => {
	if (!manifest.exports) return false;
	const keys = Object.keys(manifest.exports);
	return keys.length > 0 && keys.every((key) => key === "./package.json");
};

// A package with an import surface that is never published (exports, and no
// `publishConfig.access: "public"`) is workspace-only: it has no build, so no
// doc model, and no consumer can import it. The index is written for
// consumers, so such a package is left out rather than reported as a
// perpetually missing build. `@effected/testing`, the kit's own test support,
// is the one. A manifest with no exports at all is not judged by this.
const isWorkspaceOnly = (manifest: {
	exports?: Record<string, unknown>;
	publishConfig?: { access?: string };
}): boolean => manifest.exports !== undefined && manifest.publishConfig?.access !== "public";

const listPackages = (packagesDir: string): Pkg[] =>
	readdirSync(packagesDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.filter((dir) => existsSync(join(packagesDir, dir, "package.json")))
		.sort()
		.map((dir) => ({
			dir,
			manifest: JSON.parse(readFileSync(join(packagesDir, dir, "package.json"), "utf8")) as {
				name: string;
				exports?: Record<string, unknown>;
				publishConfig?: { access?: string };
			},
		}))
		.filter(({ manifest }) => !isBinOnly(manifest) && !isWorkspaceOnly(manifest))
		.map(({ dir, manifest }) => ({
			dir,
			name: manifest.name,
			srcDir: join(packagesDir, dir, "src"),
			modelPath: join(packagesDir, dir, "dist", "prod", "npm", "meta", `${dir}.api.json`),
			exports: manifest.exports ?? {},
		}));

// Freshness of a doc model is judged by file mtime: the model must be at
// least as new as the newest file under the package's src/. Two alternatives
// were rejected. The `generatedAt` in dist/prod/issues.json is replayed
// verbatim from the turbo cache, so on a fresh CI checkout restored from the
// remote cache it predates every source file and would call every model stale.
// A turbo cache *restore*, by contrast, writes the model anew, so its mtime is
// the restore time. The one blind spot: a cache hit whose outputs are already
// on disk rewrites nothing, so a source file touched without changing (a
// branch switch and back, a rebase) reads as stale until `--force` rebuilds —
// a loud false positive, never a silent wrong table. The guard also cannot
// see a model built by an older toolchain from unchanged source; `--only` is
// the answer there, since it never reads the other packages' models.
interface Staleness {
	readonly modelMtime: Date;
	readonly srcMtime: Date;
	readonly srcFile: string;
}

const stalenessOf = (pkg: Pkg): Staleness | undefined => {
	if (!existsSync(pkg.srcDir)) return undefined;
	const modelMtimeMs = statSync(pkg.modelPath).mtimeMs;
	let newest: { mtimeMs: number; file: string } | undefined;
	for (const rel of readdirSync(pkg.srcDir, { recursive: true, encoding: "utf8" })) {
		const stat = statSync(join(pkg.srcDir, rel));
		if (!stat.isFile()) continue;
		if (newest === undefined || stat.mtimeMs > newest.mtimeMs) newest = { mtimeMs: stat.mtimeMs, file: rel };
	}
	if (newest === undefined || newest.mtimeMs <= modelMtimeMs) return undefined;
	return {
		modelMtime: new Date(modelMtimeMs),
		srcMtime: new Date(newest.mtimeMs),
		srcFile: join("src", newest.file),
	};
};

// Resolve --only against the enumerated packages, by directory or npm name.
const selectPackages = (packages: readonly Pkg[], only: string | boolean | undefined): Pkg[] | string => {
	if (only === undefined) return [...packages];
	if (typeof only !== "string" || only.trim() === "") return "--only needs a comma-separated list of package names";
	const wanted = only
		.split(",")
		.map((name) => name.trim())
		.filter((name) => name !== "");
	const unknown = wanted.filter((name) => !packages.some((pkg) => pkg.dir === name || pkg.name === name));
	if (unknown.length > 0) {
		return `--only names no package with an import surface: ${unknown.join(", ")} (known: ${packages.map((pkg) => pkg.dir).join(", ")})`;
	}
	return packages.filter((pkg) => wanted.includes(pkg.dir) || wanted.includes(pkg.name));
};

// {@link Target} -> `Target`; {@link Target | label} / {@link Target|label} -> `label`.
// A declaration-reference selector in the target is dropped: `(Name:class)` and
// `(name:1)` print the name, `(Name:class).member` prints `Name.member`.
const LINK_RE = /\{@link\s+([^\s|}]+)(?:\s*\|\s*([^}]+))?\}/g;
const SELECTOR_RE = /\(([^()\s:]+):[A-Za-z0-9_]+\)/g;

// Pipes are escaped so the markdown table survives, backslashes first.
const escapeCell = (text: string): string => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");

// First paragraph of a TSDoc comment: strip the frame, stop at the first
// blank line, block tag, or code fence. Link macros unwrap to a backticked
// name.
const summaryOf = (doc: string | undefined): string => {
	if (!doc) return "";
	const lines = doc.split("\n").map((line) => line.replace(/^\s*\/?\*+\/?\s?/, "").trimEnd());
	const summary: string[] = [];
	for (const line of lines) {
		const text = line.trim();
		if (text.startsWith("```")) break;
		if (text.startsWith("@")) break;
		if (text === "" && summary.length > 0) break;
		if (text !== "") summary.push(text);
	}
	return escapeCell(
		summary
			.join(" ")
			.replace(
				LINK_RE,
				(_match, target: string, label: string | undefined) =>
					`\`${(label ?? target.replace(SELECTOR_RE, "$1")).trim()}\``,
			),
	);
};

// api-extractor writes a symbol the entry point never exports — a private
// brand symbol used as a computed key on a public interface, say — into the
// doc model as a "forgotten export", marked with `~` after the `!` in its
// canonical reference (`@scope/pkg!~Name:var`). Nobody can import such a
// symbol, so it is not a construct and must not be asked for an intent. Inside
// a namespace the mark stands before the member's own name (`pkg!Ns~Name:var`).
// The hand-built fixture models carry no canonicalReference; an absent one is
// exported.
const isForgottenExport = (member: ApiMember): boolean => /![^:]*~/.test(member.canonicalReference ?? "");

// Whether a namespace is a module (`export * as X`), whose item has no text of
// its own. A declared one has `declare namespace X`, and the hand-built fixture
// models may leave the field out.
const isModuleNamespace = (member: ApiMember): boolean =>
	member.kind === "Namespace" && member.excerptTokens?.length === 0;

// Whether a namespace holds something that exists at run time: a value, or a
// namespace that holds one.
const isValueNamespace = (member: ApiMember): boolean =>
	member.kind === "Namespace" &&
	(member.members ?? []).some(
		(inner) => !isForgottenExport(inner) && (VALUE_KINDS.has(inner.kind) || isValueNamespace(inner)),
	);

// API Extractor models an entry's export that shares a name with a TypeScript
// global, such as `File`, as `File_2`, in its canonical reference too. It never
// renames a namespace's member. The model cannot tell that from an export
// written `File_2`, so the source decides: an author's name is one some file
// exports, by an `export` that starts a line, and one API Extractor made up is not.
const EXPORTED_DECLARATION_RE =
	/^\s*export\s+(?:(?:declare|abstract|async)\s+)*(?:class|interface|type|(?:const\s+)?enum|const|let|var|function\s*\*?|namespace)\s+([\w$]+)/gm;
const EXPORTED_MODULE_RE = /^\s*export\s+(?:type\s+)?\*\s+as\s+([\w$]+)/gm;
const EXPORT_LIST_RE = /^\s*export\s+(?:type\s+)?\{([^}]*)\}/gm;

const writtenExports = (srcDir: string): ReadonlySet<string> => {
	const names = new Set<string>();
	for (const file of readdirSync(srcDir, { recursive: true, encoding: "utf8" })) {
		if (!/\.[cm]?tsx?$/.test(file)) continue;
		const source = readFileSync(join(srcDir, file), "utf8");
		for (const pattern of [EXPORTED_DECLARATION_RE, EXPORTED_MODULE_RE]) {
			for (const [, name] of source.matchAll(pattern)) names.add(name);
		}
		for (const [, list] of source.matchAll(EXPORT_LIST_RE)) {
			// The exported name is the last word of `Name`, `type Name` and `local as Name`.
			for (const item of list.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").split(","))
				names.add(item.trim().split(/\s+/).at(-1) ?? "");
		}
	}
	return names;
};

const exportedNames = (pkg: Pkg): ((name: string) => string) => {
	let written: ReadonlySet<string> | undefined;
	return (name) => {
		const [, original] = /^(.+)_[2-9]$/.exec(name) ?? [];
		if (original === undefined || !existsSync(pkg.srcDir)) return name;
		written ??= writtenExports(pkg.srcDir);
		return written.has(name) ? name : original;
	};
};

// The modules a source file exports as namespaces, by name. The model has no
// comment for such a namespace, so its purpose is read from the source: the
// module's `@packageDocumentation`, else a comment on the export itself. One form
// is read, `export * as X from "./X.js"` in the file the manifest names for the
// entry point (or in the module that holds a nested one). A module exported as
// `import * as X` and `export { X }`, by `export type * as X` or through an
// `export * from` gets no purpose from here.
interface ModuleExport {
	readonly file: string | undefined;
	readonly doc: string | undefined;
}

const MODULE_EXPORT_RE = /(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)?\s*export\s+\*\s+as\s+([\w$]+)\s+from\s*["']([^"']+)["']/g;
const PACKAGE_DOC = "@packageDocumentation";

const moduleExportsOf = (file: string | undefined): ReadonlyMap<string, ModuleExport> => {
	if (file === undefined || !existsSync(file)) return new Map();
	return new Map(
		[...readFileSync(file, "utf8").matchAll(MODULE_EXPORT_RE)].map(([, comment, name, specifier]) => {
			const base = resolve(dirname(file), specifier.replace(/\.js$/, ""));
			const module = [`${base}.ts`, `${base}.tsx`].find((path) => existsSync(path));
			const comments = module === undefined ? [] : (readFileSync(module, "utf8").match(/\/\*\*[\s\S]*?\*\//g) ?? []);
			// The first export's comment may be the file's own.
			const own = comment?.includes(PACKAGE_DOC) ? undefined : comment;
			const doc = comments.find((text) => text.includes(PACKAGE_DOC)) ?? own;
			return [name, { file: module, doc: doc?.replace(PACKAGE_DOC, "").replace(/\s*\*\/$/, "") }];
		}),
	);
};

// A list of items one entry point holds, at its top level or in one of its
// namespaces, with the source file that exports them.
interface Scope {
	readonly entry: string;
	readonly file: string | undefined;
	readonly members: readonly ApiMember[];
}

interface Slot {
	readonly kinds: Set<string>;
	readonly entries: Set<string>;
	// The namespace's own members, for each entry point that exports it.
	readonly scopes: Scope[];
	doc: string | undefined;
	// The first value declaration's comment: a schema const and its same-named
	// type alias share a row, and the const is what a reader calls.
	valueDoc: string | undefined;
	moduleDoc: string | undefined;
	isValue: boolean;
	isListed: boolean;
}

// The rows of `scopes`, whose names start with `namespace` when they are the
// members of one. A namespace's members follow it, and theirs get no rows.
const rowsIn = (scopes: readonly Scope[], npmName: string, namespace?: string): Row[] => {
	const byName = new Map<string, Slot>();
	for (const { entry, file, members } of scopes) {
		const modules = moduleExportsOf(members.some(({ kind }) => kind === "Namespace") ? file : undefined);
		for (const member of members) {
			if (isForgottenExport(member)) continue;
			const { name } = member;
			const slot: Slot = byName.get(name) ?? {
				kinds: new Set(),
				entries: new Set(),
				scopes: [],
				doc: undefined,
				valueDoc: undefined,
				moduleDoc: undefined,
				isValue: false,
				isListed: false,
			};
			slot.kinds.add(member.kind);
			slot.entries.add(entry);
			slot.doc ??= member.docComment || undefined;
			if (VALUE_KINDS.has(member.kind)) {
				slot.valueDoc ??= member.docComment || undefined;
				slot.isValue = true;
			}
			if (member.kind === "Namespace") {
				const module = modules.get(name);
				slot.moduleDoc ??= module?.doc;
				const isValue = isValueNamespace(member);
				slot.isValue ||= isValue;
				// A declared namespace of types is one row, a module of types is not.
				if (isValue || isModuleNamespace(member)) {
					slot.isListed = true;
					slot.scopes.push({ entry, file: module?.file, members: member.members ?? [] });
				}
			}
			byName.set(name, slot);
		}
	}
	// A class factory's synthesized base (`X_base` beside an exported `X`) is
	// an implementation detail nobody imports, whether or not this doc model's
	// api-extractor vintage marked it forgotten — drop it on the name too, so
	// the index never teaches an agent a heritage symbol exists.
	for (const name of [...byName.keys()]) {
		if (name.endsWith("_base") && byName.has(name.slice(0, -5))) byName.delete(name);
	}
	return [...byName.entries()]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.flatMap(([name, slot]) => {
			// Root entry ("") always wins the qualifier: only a name confined to
			// non-root entry points gets a derived "from `pkg/entry`" part.
			const nonRootEntry = slot.entries.has("") ? undefined : [...slot.entries].sort()[0];
			const row: Row = {
				name: namespace === undefined ? name : `${namespace}.${name}`,
				kinds: [...slot.kinds].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)),
				purpose: summaryOf(slot.valueDoc ?? slot.doc ?? slot.moduleDoc),
				required: slot.isValue,
				listed: slot.isListed,
				member: namespace !== undefined,
				...(nonRootEntry === undefined ? {} : { fromEntry: `from \`${npmName}/${nonRootEntry}\`` }),
			};
			return namespace === undefined ? [row, ...rowsIn(slot.scopes, npmName, name)] : [row];
		});
};

const rowsOf = (pkg: Pkg): Row[] => {
	const model = JSON.parse(readFileSync(pkg.modelPath, "utf8")) as { members: readonly ApiMember[] };
	const exportedName = exportedNames(pkg);
	const scopes = (model.members ?? []).map(({ name, members }) => {
		const target = pkg.exports[name === "" ? "." : `./${name}`];
		return {
			entry: name,
			file: typeof target === "string" ? resolve(dirname(pkg.srcDir), target) : undefined,
			members: (members ?? []).map((member) => ({ ...member, name: exportedName(member.name) })),
		};
	});
	return rowsIn(scopes, pkg.name);
};

// A namespace with no comment anywhere takes its annotation's purpose.
const purposeOf = (row: Row, annotation: Annotation | undefined): string =>
	row.purpose === "" && row.kinds.includes("Namespace") ? escapeCell(annotation?.purpose ?? "") : row.purpose;

type Annotations = Record<string, Record<string, Annotation>>;

const readAnnotations = (path: string): Annotations => {
	const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, Record<string, string | Annotation>>;
	const normalized: Record<string, Record<string, Annotation>> = {};
	for (const [pkg, constructs] of Object.entries(raw)) {
		normalized[pkg] = {};
		for (const [name, value] of Object.entries(constructs)) {
			normalized[pkg][name] = typeof value === "string" ? { intent: value } : value;
		}
	}
	return normalized;
};

// `pkg.Name`, split at the first dot: the name of a namespace's member has its own.
const splitTarget = (target: string): readonly [pkg: string, name: string] => {
	const dot = target.indexOf(".");
	return dot === -1 ? [target, ""] : [target.slice(0, dot), target.slice(dot + 1)];
};

interface NameOwner {
	readonly dir: string;
	readonly kinds: readonly string[];
}

const duplicateNames = (
	rowsByPkg: ReadonlyMap<string, readonly Row[]>,
): readonly (readonly [string, readonly NameOwner[]])[] => {
	const owners = new Map<string, NameOwner[]>();
	for (const [dir, rows] of rowsByPkg) {
		for (const row of rows) {
			// A member is reached through its namespace, so only the namespace's name can collide.
			if (row.member || !(row.listed || row.kinds.some((kind) => DUPLICATE_KINDS.has(kind)))) continue;
			owners.set(row.name, [...(owners.get(row.name) ?? []), { dir, kinds: row.kinds }]);
		}
	}
	return [...owners.entries()]
		.filter(([name, sharing]) => {
			if (sharing.length < 2) return false;
			const allowed = Object.hasOwn(ALLOWED_DUPLICATES, name) ? ALLOWED_DUPLICATES[name].packages : [];
			return !sharing.every(({ dir }) => allowed.includes(dir));
		})
		.sort(([a], [b]) => (a < b ? -1 : 1));
};

const main = () => {
	const { command, flags } = parseArgs(process.argv.slice(2));
	if (command !== "generate" && command !== "check") {
		console.error(`unknown command: ${String(command)} (expected generate|check)`);
		process.exit(1);
	}
	const packagesDir = resolve(String(flags.get("packages") ?? join(repoRoot, "packages")));
	const annotationsPath = resolve(
		String(flags.get("annotations") ?? join(repoRoot, "plugin", "scripts", "construct-annotations.json")),
	);
	const allPackages = listPackages(packagesDir);
	const selected = selectPackages(allPackages, flags.get("only"));
	if (typeof selected === "string") {
		console.error(selected);
		process.exit(1);
	}
	const annotations = readAnnotations(annotationsPath);

	// The doc models this run reads: the selected packages, plus — for check —
	// the packages their `implements` links target, which the dangling-link
	// test resolves against. Nothing else is read, so nothing else is judged.
	const readDirs = new Set(selected.map((pkg) => pkg.dir));
	if (command === "check") {
		for (const pkg of selected) {
			for (const annotation of Object.values(annotations[pkg.dir] ?? {})) {
				if (annotation.implements === undefined) continue;
				const [targetPkg] = splitTarget(annotation.implements);
				if (allPackages.some((candidate) => candidate.dir === targetPkg)) {
					readDirs.add(targetPkg);
				}
			}
		}
	}
	const packages = allPackages.filter((pkg) => readDirs.has(pkg.dir));

	const missing = packages.filter((pkg) => !existsSync(pkg.modelPath));
	if (missing.length > 0) {
		console.error("build first: no doc model for the following packages (run `pnpm build`):");
		for (const pkg of missing) console.error(`  ${pkg.dir} (expected ${pkg.modelPath})`);
	}
	const stale = packages
		.filter((pkg) => existsSync(pkg.modelPath))
		.flatMap((pkg) => {
			const staleness = stalenessOf(pkg);
			return staleness === undefined ? [] : [{ pkg, staleness }];
		});
	if (stale.length > 0) {
		console.error("stale doc model: these packages' sources are newer than their doc models:");
		for (const { pkg, staleness } of stale) {
			console.error(
				`  ${pkg.dir}: model built ${staleness.modelMtime.toISOString()}, but ${staleness.srcFile} modified ${staleness.srcMtime.toISOString()}`,
			);
		}
		console.error(`rebuild them first: pnpm build ${stale.map(({ pkg }) => `--filter ${pkg.name}`).join(" ")}`);
		console.error(
			"(if a package is still stale after that build, turbo replayed a cache hit onto an unchanged model: the source was touched without changing; add --force)",
		);
		if (flags.get("only") === undefined) {
			console.error("or regenerate just the packages you changed: --only <pkg,...>");
		}
	}
	const modelsExit = missing.length > 0 ? 2 : stale.length > 0 ? 3 : 0;
	// generate writes nothing from a partial set of models. check goes on to
	// judge the packages whose models are current, so one stale package does not
	// hide another's annotation problems, and then exits with the model code.
	if (modelsExit !== 0 && command === "generate") process.exit(modelsExit);
	const unread = new Set([...missing, ...stale.map(({ pkg }) => pkg)].map((pkg) => pkg.dir));
	if (unread.size > 0) {
		console.error(
			`the ${unread.size === 1 ? "package" : `${unread.size} packages`} above went unchecked; the rest were checked:`,
		);
	}

	const rowsByPkg = new Map(packages.filter((pkg) => !unread.has(pkg.dir)).map((pkg) => [pkg.dir, rowsOf(pkg)]));
	// Names come from every manifest, not just the models read, so a
	// cross-package link renders the same whichever packages a run selects.
	const nameByDir = new Map(allPackages.map((pkg) => [pkg.dir, pkg.name]));
	const selectedDirs = new Set(selected.map((pkg) => pkg.dir));

	// Invert `implements` links so the contract side names its implementations.
	const implementedBy = new Map<string, { pkg: string; name: string }[]>();
	for (const [pkg, constructs] of Object.entries(annotations)) {
		for (const [name, annotation] of Object.entries(constructs)) {
			if (!annotation.implements) continue;
			const list = implementedBy.get(annotation.implements) ?? [];
			list.push({ pkg, name });
			implementedBy.set(annotation.implements, list);
		}
	}

	if (command === "check") {
		let failed = false;
		for (const [pkg, constructs] of Object.entries(annotations)) {
			// Under --only, another package's annotations are out of scope; an
			// annotated package that does not exist is reported by a full run.
			if (flags.get("only") !== undefined && !selectedDirs.has(pkg)) continue;
			if (unread.has(pkg)) continue;
			const rows = rowsByPkg.get(pkg);
			if (!rows) {
				console.error(`stale annotations: package \`${pkg}\` does not exist`);
				failed = true;
				continue;
			}
			const names = new Set(rows.map((row) => row.name));
			for (const [name, annotation] of Object.entries(constructs)) {
				if (!names.has(name)) {
					console.error(`stale annotation: ${pkg}.${name} is no longer exported`);
					failed = true;
				}
				if (
					annotation.purpose !== undefined &&
					rows.some((row) => row.name === name && !row.kinds.includes("Namespace"))
				) {
					console.error(`misplaced purpose: ${pkg}.${name} is no namespace, so its purpose is its TSDoc summary`);
					failed = true;
				}
				if (annotation.implements) {
					const [targetPkg, targetName] = splitTarget(annotation.implements);
					if (unread.has(targetPkg)) continue;
					const targetNames = rowsByPkg.get(targetPkg)?.map((row) => row.name);
					if (!targetNames?.includes(targetName)) {
						console.error(`dangling implements: ${pkg}.${name} -> ${annotation.implements}`);
						failed = true;
					}
				}
			}
		}
		if (flags.get("require-intent") === true) {
			let unannotated = 0;
			let purposeless = 0;
			for (const [pkg, rows] of rowsByPkg) {
				if (!selectedDirs.has(pkg)) continue;
				for (const row of rows) {
					const annotation = annotations[pkg]?.[row.name];
					if (row.required && !row.member && (annotation?.intent ?? "").trim() === "") {
						console.error(`missing intent annotation: ${pkg}.${row.name} (${row.kinds.join(" + ")})`);
						unannotated++;
					}
					if ((row.member || row.listed) && purposeOf(row, annotation).trim() === "") {
						console.error(`missing purpose: ${pkg}.${row.name} (${row.kinds.join(" + ")})`);
						purposeless++;
					}
				}
			}
			if (unannotated > 0) {
				console.error(`\n${unannotated} value-kind constructs lack an intent annotation.`);
				console.error("Author them in plugin/scripts/construct-annotations.json (see .claude/skills/constructs).");
				failed = true;
			}
			if (purposeless > 0) {
				console.error(`\n${purposeless} namespaces or members of one have no purpose.`);
				console.error(
					"Give a member a TSDoc summary. A module's purpose is its @packageDocumentation comment, found only when the source exports it as `export * as X from \"./X.js\"`, not by `import * as X`, `export type * as X` or `export * from`. Otherwise give the namespace's annotation a `purpose`.",
				);
				failed = true;
			}
		}
		for (const [name, sharing] of duplicateNames(rowsByPkg)) {
			const owners = sharing.map(({ dir, kinds }) => `${nameByDir.get(dir) ?? dir} (${kinds.join(" + ")})`).join(", ");
			console.error(`duplicate export name \`${name}\`: ${owners}`);
			console.error(
				"  One package owns a name: import it, rename one, or add it to ALLOWED_DUPLICATES with the reason.",
			);
			failed = true;
		}
		process.exit(modelsExit !== 0 ? modelsExit : failed ? 1 : 0);
	}

	const outDir = resolve(
		String(flags.get("out") ?? join(repoRoot, "plugin", "skills", "effected-packages", "references", "constructs")),
	);
	mkdirSync(outDir, { recursive: true });
	for (const pkg of selected) {
		const rows = rowsByPkg.get(pkg.dir) ?? [];
		const lines: string[] = [
			`# ${nameByDir.get(pkg.dir)} constructs`,
			"",
			"<!-- GENERATED by plugin/scripts/generate-constructs.mts — do not edit.",
			"     Edit plugin/scripts/construct-annotations.json and regenerate. -->",
			"",
			"| Construct | Kind | Purpose | Reach for it when |",
			"| --- | --- | --- | --- |",
		];
		for (const row of rows) {
			const annotation = annotations[pkg.dir]?.[row.name];
			const parts: string[] = [];
			if (row.fromEntry) parts.push(row.fromEntry);
			if (annotation?.intent) parts.push(annotation.intent);
			if (annotation?.implements) {
				const [targetPkg, targetName] = splitTarget(annotation.implements);
				parts.push(`implements \`${targetName}\` from \`${nameByDir.get(targetPkg) ?? targetPkg}\``);
			}
			for (const impl of implementedBy.get(`${pkg.dir}.${row.name}`) ?? []) {
				parts.push(`implemented by \`${impl.name}\` in \`${nameByDir.get(impl.pkg) ?? impl.pkg}\``);
			}
			const cells = [
				`\`${row.name}\``,
				row.kinds.join(" + "),
				purposeOf(row, annotation),
				escapeCell(parts.join(" — ")),
			];
			lines.push(`|${cells.map((cell) => (cell === "" ? " " : ` ${cell} `)).join("|")}|`);
		}
		lines.push("");
		writeFileSync(join(outDir, `${pkg.dir}.md`), lines.join("\n"));
	}
};

main();
