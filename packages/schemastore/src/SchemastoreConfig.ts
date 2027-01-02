import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as CatalogEntry from "./CatalogEntry.js";
import * as DriftPolicy from "./DriftPolicy.js";
import * as HostedSchema from "./HostedSchema.js";
import { isHostedSchema } from "./internal/hostedSchema.js";
import { stampVersion } from "./internal/version.js";
import * as SchemaTarget from "./SchemaTarget.js";
import * as SchemaVersioning from "./SchemaVersioning.js";

const ConfigBrand: unique symbol = Symbol.for("@effected/schemastore/SchemastoreConfig");

/**
 * The SchemaStore `catalog.json` fields a schema entry declares, minus
 * `url`/`versions` — those are derived from the entry's `baseUrl`, `layout`
 * and `versions`/`current` by the config it is part of, so they cannot disagree
 * with the schema's own identity.
 *
 * @public
 */
export interface CatalogInput {
	/**
	 * The entry's display name in the catalog — what an editor or SchemaStore
	 * shows. Defaults to the schema's key. Only the catalog entry's `name`
	 * changes: the key still names the file, `$id` and every catalog URL, so
	 * a versioned `<version>/<name>.json` layout keeps its short file names.
	 * Must be non-empty, and unique among the config's cataloged schemas
	 * (compared after defaulting, so it must not equal another cataloged
	 * schema's key either).
	 */
	readonly name?: string;
	/** The catalog description. */
	readonly description: string;
	/** Glob patterns editors match files against; must be non-empty. */
	readonly fileMatch: ReadonlyArray<string>;
}

/**
 * One schema a `schemastore.config.ts` declares, keyed by its own file base
 * name in the config's `schemas`. `$id`, the write `path` and
 * every catalog URL are derived from `outputDir`, `baseUrl` (this entry's, or
 * the config's default) and `layout` — never spelled out by hand.
 *
 * @public
 */
export interface SchemaEntryInput {
	/** The Effect Schema source the document is generated from. */
	readonly schema: Schema.Constraint;
	/**
	 * The schema's hosted identity, when the application already holds one
	 * (to derive its `$schema` URL from). Supplies `baseUrl`, `versions`,
	 * `current` and `layout`, which must then not be spelled here, and its
	 * `name` must equal this entry's key.
	 */
	readonly hosted?: HostedSchema.HostedSchema;
	/**
	 * Every version label this schema advertises. Omit for an unversioned
	 * schema (`<name>.json`). An empty array is rejected — omit the field
	 * instead. Two labels that compare equal under
	 * {@link SchemaVersioning.Order} (`"1.2"` and `"1.2.0"`) are rejected as
	 * one version spelled twice.
	 */
	readonly versions?: ReadonlyArray<string>;
	/**
	 * Which of `versions` is the one generated at this entry's `path`/`$id`;
	 * the rest become {@link SchemastoreConfig.ResolvedSchema.frozen} files the CLI verifies
	 * but does not regenerate. Defaults to the newest label under
	 * {@link SchemaVersioning.Order}. Requires `versions`, and must name one
	 * of them.
	 */
	readonly current?: string;
	/**
	 * Where this schema is hosted: the literal `"schemastore"` (the only
	 * value that puts `$id` on `https://json.schemastore.org` and the catalog
	 * URL on `https://www.schemastore.org`, and forces the `"flat"`
	 * layout) or an `https://` URL used as ONE base for both `$id` and the
	 * catalog URL. Falls back to the config's own `baseUrl` when
	 * omitted; an entry with neither is rejected.
	 */
	readonly baseUrl?: string;
	/**
	 * How a versioned document's path/URL nests relative to its base — see
	 * {@link SchemaVersioning.SchemaLayout}. Defaults to `"versioned"` for a custom `baseUrl`,
	 * and is rejected outright under `baseUrl: "schemastore"`, which serves
	 * only the flat layout.
	 */
	readonly layout?: SchemaVersioning.SchemaLayout;
	/**
	 * Whether a versioned file name carries the `-<version>` suffix
	 * (`<version>/<name>-<version>.json`, the default) or the version
	 * directory alone names it (`<version>/<name>.json`). `false` requires
	 * the `"versioned"` layout. Owned by `hosted` when that is given.
	 */
	readonly appendVersion?: boolean;
	/**
	 * The rules this schema's changes are held to: a preset name or the rules
	 * spelled out (see {@link DriftPolicy.DriftTolerance}), resolved over
	 * the config's own `drift`, so a field left out keeps the
	 * config's. Forwarded to {@link SchemaTarget.(make:1)} as
	 * `changes`.
	 */
	readonly drift?: DriftPolicy.DriftTolerance;
	/**
	 * The catalog entry to assemble for this schema. Required under
	 * `baseUrl: "schemastore"` (every SchemaStore-hosted document is
	 * cataloged); optional under a custom host.
	 */
	readonly catalog?: CatalogInput;
	/** Forwarded to {@link SchemaTarget.(make:1)}'s `jsonSchema`. */
	readonly jsonSchema?: Schema.ToJsonSchemaOptions;
	/** Forwarded to {@link SchemaTarget.(make:1)}'s `rootAnnotations`. */
	readonly rootAnnotations?: Readonly<Record<string, unknown>>;
}

/**
 * What a `schemastore.config.ts` declares, before it is validated: a directory
 * every derived path is written under, top-level defaults for `baseUrl` and
 * `drift`, and the keyed set of schemas to derive.
 *
 * @public
 */
export interface Input {
	/**
	 * This config's identity: the base name of the catalog slice it owns
	 * (`<catalogDir>/<name>.json`). Configs sharing a `catalogDir` must each
	 * carry a distinct one — distinct case-insensitively, since on a
	 * case-insensitive volume `docs` and `Docs` name one file and overwrite
	 * each other; it must be a simple file base name (no separators, no
	 * whitespace).
	 */
	readonly name: string;
	/** The directory every derived `path` is written under; a trailing slash is trimmed. */
	readonly outputDir: string;
	/** The default {@link SchemastoreConfig.SchemaEntryInput.baseUrl} for an entry that declares none. */
	readonly baseUrl?: string;
	/**
	 * The rules every schema is held to unless its own
	 * {@link SchemastoreConfig.SchemaEntryInput.drift} says otherwise. Defaults to `"semantic"`:
	 * annotations write, a contract change needs a version bump (refused for a
	 * schema with no pinned version).
	 */
	readonly drift?: DriftPolicy.DriftTolerance;
	/** What a build does when it finds drift. Defaults to `"error"`. */
	readonly onDrift?: DriftPolicy.OnDrift;
	/**
	 * The directory of catalog slices, one per config: this config writes its
	 * own entries to `<catalogDir>/<name>.json`, and the CLI maintains the
	 * merged `catalog.json` — every slice in the directory, united — in the
	 * directory's parent. Defaults to `<outputDir>/catalogs`, so
	 * the merged catalog lands at `<outputDir>/catalog.json`. Every `*.json`
	 * file in it is read as a slice, so it holds nothing else, must not be
	 * `outputDir` itself, and must not be the merged catalog's own path.
	 * Every config that shares a merged catalog must share the same
	 * `catalogDir`, under a `name` unique case-insensitively among them: two
	 * sibling directories (`schemas/catalogs`, `schemas/more`) both merge into
	 * `schemas/catalog.json` from different slice sets and overwrite each
	 * other — no single config can detect it.
	 */
	readonly catalogDir?: string;
	/**
	 * The schemas to derive, keyed by file base name — the key IS the
	 * `name` every derived path and URL is built from, so it must be a
	 * simple file base name (no separators, no whitespace).
	 */
	readonly schemas: Readonly<Record<string, SchemaEntryInput>>;
}

/**
 * One version of a schema that is advertised (via `versions`) but not the
 * one currently generated — a file the CLI verifies before any write (it
 * exists, and its own `$id` is the derived one — the rest of its content is
 * never compared), never regenerates.
 *
 * @public
 */
export interface FrozenVersion {
	/** The frozen version label. */
	readonly version: SchemaVersioning.SchemaVersion;
	/** The path the frozen file lives at. */
	readonly path: string;
	/** The `$id` the frozen document must declare; differs from `url` only under `baseUrl: "schemastore"`. */
	readonly $id: string;
	/** The catalog URL the frozen file is hosted at. */
	readonly url: string;
}

/**
 * One schema entry of a config, resolved: the {@link SchemaTarget.SchemaTarget} to
 * generate, its frozen predecessor versions, and its assembled catalog entry
 * and hosted schema, if any.
 *
 * @public
 */
export interface ResolvedSchema {
	/** The schema's key in the config's `schemas`. */
	readonly name: string;
	/** The target to generate at the current version (or the sole, unversioned target). */
	readonly target: SchemaTarget.SchemaTarget;
	/** Every OTHER advertised version, as a frozen file to verify. */
	readonly frozen: ReadonlyArray<FrozenVersion>;
	/** The assembled catalog entry, when {@link SchemastoreConfig.SchemaEntryInput.catalog} was given. */
	readonly catalog?: CatalogEntry.CatalogEntry;
	/**
	 * The {@link SchemastoreConfig.SchemaEntryInput.hosted} value exactly as it was given. It may come
	 * from another copy of this package; the version stamp it carries says which,
	 * and `SchemastoreVersion` reads it.
	 */
	readonly hosted?: HostedSchema.HostedSchema;
}

/**
 * The validated, defaults-filled config: the default export of a
 * `schemastore.config.ts`, which the CLI consumes. It carries a brand, by which
 * `isSchemastoreConfig` of `@effected/schemastore` recognises it.
 *
 * @public
 */
export interface SchemastoreConfig {
	readonly [ConfigBrand]: true;
	/** This config's identity: the base name of its catalog slice. */
	readonly name: string;
	/** The directory every derived `path` is written under, trailing slash trimmed. */
	readonly outputDir: string;
	/** What a build does when it finds drift. */
	readonly onDrift: DriftPolicy.OnDrift;
	/** The directory of catalog slices; this config's own is `<catalogDir>/<name>.json`. */
	readonly catalogDir: string;
	/** Every schema, resolved. */
	readonly schemas: ReadonlyArray<ResolvedSchema>;
}

const fail = (message: string): never => {
	throw new Error(`defineConfig: ${message}`);
};

const trimSlashes = (dir: string): string => {
	let end = dir.length;
	while (end > 1 && dir.charCodeAt(end - 1) === 47) {
		end -= 1;
	}
	return dir.slice(0, end);
};

// Exhaustive over the union by construction: a member missing from the record
// is a compile error, so the literal list cannot drift from the exported type.
const members = <K extends string>(record: Record<K, null>): ReadonlyArray<K> => Object.keys(record) as Array<K>;

const ChangeActionInput = Schema.Literals(members<DriftPolicy.ChangeAction>({ write: null, bump: null, refuse: null }));
const DriftToleranceInput = Schema.Union([
	Schema.Literals(members<DriftPolicy.DriftPreset>({ open: null, semantic: null, strict: null })),
	Schema.Struct({
		annotations: Schema.optionalKey(
			Schema.Union([
				ChangeActionInput,
				Schema.Struct({
					added: Schema.optionalKey(ChangeActionInput),
					changed: Schema.optionalKey(ChangeActionInput),
					removed: Schema.optionalKey(ChangeActionInput),
				}),
			]),
		),
		contract: Schema.optionalKey(ChangeActionInput),
	}),
]);

// The spellings the drift model replaced, refused with the replacement named
// rather than a bare unknown-key or literal error: a config written for the old
// model must not load as if it said nothing.
const legacyDrift = (where: string, input: unknown): void => {
	if (Predicate.isObject(input) && Object.hasOwn(input, "published") && input.published !== undefined) {
		fail(
			`${where}sets "published", which was removed: state what its changes may do instead, with drift: "semantic" (annotations write, a contract change needs a version bump), "strict", "open", or drift: { annotations, contract } (each "write", "bump" or "refuse")`,
		);
	}
	if (Predicate.isObject(input) && input.drift === "allow") {
		fail(`${where}sets drift: "allow", which was renamed: write drift: "open"`);
	}
};
const OnDriftInput = Schema.Literals(members<DriftPolicy.OnDrift>({ error: null, warn: null }));
const LayoutInput = Schema.Literals(members<SchemaVersioning.SchemaLayout>({ flat: null, versioned: null }));

// Passed through by reference (a declaration validates but never rebuilds):
// the schema is a function at runtime, and the two option bags carry keys
// this module has no business enumerating.
const EffectSchemaInput = Schema.declare((u): u is Schema.Constraint => Schema.isSchema(u), {
	expected: "an Effect Schema",
});
const OptionsInput = Schema.declare((u): u is Readonly<Record<string, unknown>> => Predicate.isObject(u), {
	expected: "an object",
});

// By brand, not `instanceOf`: a HostedSchema from another copy of this package
// fails `instanceof` inside the config's own evaluation, where no tool's flag
// can reach. Recognizing it here lets the engine decide about the mismatch.
const HostedInput = Schema.declare(isHostedSchema, { expected: "a HostedSchema" });

const CatalogBlockInput = Schema.Struct({
	name: Schema.optionalKey(Schema.NonEmptyString),
	description: Schema.String,
	fileMatch: Schema.NonEmptyArray(Schema.String),
});

const EntryInput = Schema.Struct({
	schema: EffectSchemaInput,
	hosted: Schema.optionalKey(HostedInput),
	versions: Schema.optionalKey(Schema.Array(Schema.String)),
	current: Schema.optionalKey(Schema.String),
	baseUrl: Schema.optionalKey(Schema.String),
	layout: Schema.optionalKey(LayoutInput),
	appendVersion: Schema.optionalKey(Schema.Boolean),
	drift: Schema.optionalKey(DriftToleranceInput),
	catalog: Schema.optionalKey(CatalogBlockInput),
	jsonSchema: Schema.optionalKey(OptionsInput),
	rootAnnotations: Schema.optionalKey(OptionsInput),
});

const ConfigInput = Schema.Struct({
	name: Schema.String,
	outputDir: Schema.NonEmptyString,
	baseUrl: Schema.optionalKey(Schema.String),
	drift: Schema.optionalKey(DriftToleranceInput),
	onDrift: Schema.optionalKey(OnDriftInput),
	catalogDir: Schema.optionalKey(Schema.NonEmptyString),
	schemas: Schema.Record(Schema.String, Schema.Unknown),
});

// A config is typed by a human, so an unknown key is a typo to report, not
// noise to drop; every issue is reported, on one line, under the caller's
// prefix.
const DECODE_OPTIONS = { onExcessProperty: "error", errors: "all" } as const;

// A config computes optionals conditionally (`versions: pinned ? [...] :
// undefined`), and this repo's tsconfig does not set
// exactOptionalPropertyTypes, so a present-but-undefined key typechecks; the
// decode would reject it where the hand guards read it as absent. Dropping
// those keys keeps "undefined means omitted" for user-authored input. One
// level only: nested blocks are decoded on their own, except the catalog
// block, whose one optional (`name`) is dropped the same way by
// `withoutUndefinedCatalog`.
const withoutUndefined = (input: unknown): unknown =>
	Predicate.isObject(input)
		? Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
		: input;

const withoutUndefinedCatalog = (entry: unknown): unknown =>
	Predicate.isObject(entry) && "catalog" in entry ? { ...entry, catalog: withoutUndefined(entry.catalog) } : entry;

const decodeOrThrow = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, input: unknown, prefix: string) =>
	Result.getOrThrowWith(
		Schema.decodeUnknownResult(schema)(input, DECODE_OPTIONS),
		(error) => new Error(`defineConfig: ${prefix}${error.message.replace(/\n\s*/g, " ")}`),
	);

type Entry = typeof EntryInput.Type;

// The identity an entry resolves to: its `hosted` value, else one built from
// the hand-spelled fields and the config default. Either way HostedSchema
// owns the hosting and version rules, so the two spellings cannot diverge.
const resolveIdentity = (name: string, entry: Entry, defaultBaseUrl: string | undefined): HostedSchema.HostedSchema => {
	const decodeIdentity = (fields: Readonly<Record<string, unknown>>): HostedSchema.HostedSchema =>
		Result.getOrThrowWith(
			Schema.decodeUnknownResult(HostedSchema.HostedSchema)(withoutUndefined(fields)),
			(error) => new Error(`defineConfig: ${error.message.replace(/\n\s*/g, " ")}`),
		);
	if (entry.hosted !== undefined) {
		if (entry.hosted.name !== name) {
			return fail(`schema "${name}" is keyed differently from its hosted identity "${entry.hosted.name}"`);
		}
		const spelled = (["baseUrl", "versions", "current", "layout", "appendVersion"] as const).filter(
			(key) => entry[key] !== undefined,
		);
		if (spelled.length > 0) {
			return fail(
				`schema "${name}" declares ${spelled.map((key) => `"${key}"`).join(", ")} beside hosted; the hosted identity owns them`,
			);
		}
		if (entry.hosted instanceof HostedSchema.HostedSchema) {
			return entry.hosted;
		}
		// Another copy's value: its raw fields are the shared contract, so this
		// copy's own rules and derivations answer, whatever that copy's getters do.
		const { baseUrl, versions, current, layout, appendVersion } = entry.hosted;
		return decodeIdentity({ name, baseUrl, versions, current, layout, appendVersion });
	}
	const baseUrl = entry.baseUrl ?? defaultBaseUrl;
	if (baseUrl === undefined) {
		return fail(`schema "${name}" has no baseUrl and the config declares no default`);
	}
	return decodeIdentity({
		name,
		baseUrl,
		versions: entry.versions,
		current: entry.current,
		layout: entry.layout,
		appendVersion: entry.appendVersion,
	});
};

const resolveEntry = (
	name: string,
	input: unknown,
	defaults: { readonly baseUrl: string | undefined; readonly drift: DriftPolicy.ChangeRules },
	outputDir: string,
): ResolvedSchema => {
	if (!SchemaVersioning.isSimpleName(name)) {
		return fail(`schema "${name}" must be keyed by a simple file base name (no separators, no whitespace)`);
	}
	legacyDrift(`schema "${name}" `, input);
	const entry = decodeOrThrow(EntryInput, withoutUndefinedCatalog(withoutUndefined(input)), `schema "${name}" `);
	const changes = DriftPolicy.rules(entry.drift, defaults.drift);
	const hosted = resolveIdentity(name, entry, defaults.baseUrl);
	if (hosted.baseUrl === "schemastore" && entry.catalog === undefined) {
		return fail(`schema "${name}" must declare a catalog block under baseUrl "schemastore"`);
	}
	const versions = hosted.resolvedVersions;
	const current = Option.getOrUndefined(hosted.resolvedCurrent);
	const file = (version?: SchemaVersioning.SchemaVersion) => `${outputDir}/${hosted.fileNameFor(version)}`;
	const generation = {
		...(entry.jsonSchema !== undefined ? { jsonSchema: entry.jsonSchema as Schema.ToJsonSchemaOptions } : {}),
		...(entry.rootAnnotations !== undefined ? { rootAnnotations: entry.rootAnnotations } : {}),
	};
	const target =
		current === undefined
			? SchemaTarget.make({
					schema: entry.schema,
					$id: hosted.idFor(current),
					name,
					path: file(current),
					changes,
					...generation,
				})
			: SchemaTarget.make({
					schema: entry.schema,
					$id: hosted.idFor(current),
					name,
					path: file(current),
					version: current,
					changes,
					...generation,
				});
	const frozen: ReadonlyArray<FrozenVersion> = versions
		.filter((v) => v !== current)
		.map((version) => ({ version, path: file(version), $id: hosted.idFor(version), url: hosted.urlFor(version) }));
	const catalog =
		entry.catalog === undefined
			? undefined
			: CatalogEntry.make({
					name: entry.catalog.name ?? name,
					fileBaseName: name,
					description: entry.catalog.description,
					fileMatch: entry.catalog.fileMatch,
					baseUrl: hosted.catalogBase,
					layout: hosted.resolvedLayout,
					appendVersion: hosted.resolvedAppendVersion,
					...(current !== undefined ? { versions, current } : {}),
				});
	return {
		name,
		target,
		frozen,
		...(catalog !== undefined ? { catalog } : {}),
		...(entry.hosted !== undefined ? { hosted: entry.hosted } : {}),
	};
};

// Lexical path normalisation, so two spellings of one output (`./a.json`,
// `x/../a.json`, `a.json/`) collide here rather than at write time. This is
// a pure module with no `Path` service, so it is a string walk, not
// `posix.normalize`: collapse `.` and empty segments, resolve `..` against
// a preceding segment, keep a leading `..` (or `/`) as-is. The loader
// re-checks on the absolute paths it resolves, which catches what a
// lexical pass cannot (`../x/a.json` versus `a.json` from another root).
const normalizePath = (raw: string): string => {
	const absolute = raw.startsWith("/");
	const out: Array<string> = [];
	for (const segment of raw.split("/")) {
		if (segment === "" || segment === ".") {
			continue;
		}
		if (segment === "..") {
			if (out.length > 0 && out[out.length - 1] !== "..") {
				out.pop();
			} else if (!absolute) {
				out.push(segment);
			}
			continue;
		}
		out.push(segment);
	}
	return `${absolute ? "/" : ""}${out.join("/")}`;
};

// Every `*.json` file directly in `catalogDir` is read as a catalog slice,
// so a derived document there would be merged as a (malformed) slice by
// every config sharing the directory. `outputDir` itself is refused
// outright: another config's documents may sit there too.
const assertCatalogDirHoldsOnlySlices = (
	catalogDir: string,
	outputDir: string,
	documents: ReadonlyArray<string>,
): void => {
	const dir = normalizePath(catalogDir);
	if (dir === normalizePath(`${catalogDir}/../catalog.json`)) {
		fail(`catalogDir "${catalogDir}" must not be the merged catalog's path (catalog.json in its parent)`);
	}
	if (dir === normalizePath(outputDir)) {
		fail(`catalogDir "${catalogDir}" must not be outputDir: every *.json file in it is read as a catalog slice`);
	}
	for (const document of documents) {
		if (normalizePath(`${document}/..`) === dir) {
			fail(`output path "${document}" sits in catalogDir "${catalogDir}", which holds only catalog slices`);
		}
	}
};

// The key used to guarantee a unique catalog name; a display name decoupled
// from it does not, so two entries of one config advertising one name are
// refused here — across configs, the CLI's merge refuses it.
const assertUniqueCatalogNames = (schemas: ReadonlyArray<ResolvedSchema>): void => {
	const owners = new Map<string, string>();
	for (const schema of schemas) {
		if (schema.catalog === undefined) {
			continue;
		}
		const owner = owners.get(schema.catalog.name);
		if (owner !== undefined) {
			fail(`schemas "${owner}" and "${schema.name}" both name their catalog entry "${schema.catalog.name}"`);
		}
		owners.set(schema.catalog.name, schema.name);
	}
};

const assertUniquePaths = (paths: ReadonlyArray<string>): void => {
	const seen = new Set<string>();
	for (const p of paths) {
		const normalized = normalizePath(p);
		if (seen.has(normalized)) {
			fail(`output path "${p}" is declared twice`);
		}
		seen.add(normalized);
	}
};

/**
 * Validate and assemble a `schemastore.config.ts` value.
 *
 * @remarks
 * `@effected/schemastore` exports this function as `defineConfig`, and
 * `@effected/plugin` as `defineSchemastore`.
 *
 * Pure: no IO, no Effect. `$id`, the write `path` and every catalog URL are
 * derived from ONE layout (`outputDir`, `baseUrl` and `layout`) so they
 * cannot disagree with each other. `versions` names every label a schema
 * advertises; `current` (default: the newest under
 * {@link SchemaVersioning.Order}) is the one generated at `target`, and every
 * other label becomes a {@link SchemastoreConfig.FrozenVersion} the CLI verifies but does not
 * regenerate. `baseUrl: "schemastore"` expands to
 * `https://json.schemastore.org` for `$id` and `https://www.schemastore.org`
 * for the catalog URL, forcing the `"flat"` layout; any other `baseUrl` is
 * used as one base for both, defaulting to the `"versioned"` layout.
 *
 * Throws a plain `Error` (never a raw `TypeError`) on every malformed
 * input. The shape is decoded once per level with a `Schema.Struct`
 * (`errors: "all"`, so every issue on an entry is reported at once, and
 * `onExcessProperty: "error"`, so a typo'd key is named rather than
 * dropped); the message is `defineConfig: schema "<name>" ` followed by the
 * decode issues (`Expected string at ["baseUrl"]`). After a shape-clean
 * decode the cross-field rules run: the entry's identity — its
 * {@link HostedSchema.HostedSchema}, or one built from `baseUrl`/`versions`/`current`/
 * `layout` and the config default — is validated by `HostedSchema` itself
 * (a `hosted` entry must be keyed by `hosted.name` and must not spell those
 * four fields beside it); the config `name` is required (a missing one
 * fails `defineConfig: name is required — …`, naming what it is for), and
 * it and every schema key must be simple file base names; a `catalog` is required under
 * `baseUrl: "schemastore"`; two cataloged schemas whose catalog
 * entries resolve to one `name` (a `catalog.name`, else the key) are
 * rejected, naming both keys; an empty `schemas` record is rejected; a
 * `catalogDir` that is `outputDir`, that is the merged catalog's own path,
 * or that a derived document sits directly in, is rejected (every `*.json`
 * file there is read as a catalog slice); and an output path (a target, a frozen file, this config's
 * catalog slice `<catalogDir>/<name>.json`, or the merged catalog
 * `catalog.json` in `catalogDir`'s parent) declared twice is rejected after
 * a lexical normalisation (`./`, `..`, trailing `/`) — the CLI's loader
 * re-checks on the resolved absolute paths. Branding the result lets a loader recognise a config
 * module's default export, through `isSchemastoreConfig` of `@effected/schemastore`.
 *
 * @example
 * ```ts
 * import { SchemastoreConfig } from "@effected/schemastore";
 * import { Schema } from "effect";
 *
 * const Config = Schema.Struct({ name: Schema.String });
 *
 * export default SchemastoreConfig.defineConfig({
 * 	name: "my-tool",
 * 	outputDir: "schemas",
 * 	baseUrl: "https://example.com/schemas",
 * 	schemas: { config: { schema: Config } },
 * });
 * ```
 *
 * @public
 */
export const defineConfig = (input: Input): SchemastoreConfig => {
	const raw = withoutUndefined(input);
	// A plain-JS config gets no compile-time hint that `name` is required, so
	// its absence names what the field is for rather than the bare decode.
	if (Predicate.isObject(raw) && !Object.hasOwn(raw, "name")) {
		return fail("name is required — the base name of this config's catalog slice (<catalogDir>/<name>.json)");
	}
	legacyDrift("the config ", raw);
	const config = decodeOrThrow(ConfigInput, raw, "");
	if (!SchemaVersioning.isSimpleName(config.name)) {
		return fail(`name "${config.name}" must be a simple file base name (no separators, no whitespace)`);
	}
	const outputDir = trimSlashes(config.outputDir);
	if (Object.keys(config.schemas).length === 0) {
		return fail("at least one schema is required");
	}
	// Resolved once here, even when every entry overrides it; each entry's own
	// `drift` resolves over it.
	const defaults = { baseUrl: config.baseUrl, drift: DriftPolicy.rules(config.drift ?? DriftPolicy.defaults.policy) };
	const schemas = Object.entries(config.schemas).map(([name, entry]) => resolveEntry(name, entry, defaults, outputDir));
	assertUniqueCatalogNames(schemas);
	const catalogDir = config.catalogDir !== undefined ? trimSlashes(config.catalogDir) : `${outputDir}/catalogs`;
	const documents = schemas.flatMap((s) => [s.target.path, ...s.frozen.map((f) => f.path)]);
	assertCatalogDirHoldsOnlySlices(catalogDir, outputDir, documents);
	assertUniquePaths([...documents, `${catalogDir}/${config.name}.json`, `${catalogDir}/../catalog.json`]);
	const result: SchemastoreConfig = {
		[ConfigBrand]: true,
		name: config.name,
		outputDir,
		onDrift: config.onDrift ?? DriftPolicy.defaults.onDrift,
		catalogDir,
		schemas,
	};
	return stampVersion(result);
};

/**
 * Whether a value is a config produced by {@link SchemastoreConfig.defineConfig} — the check a
 * loader runs on a config module's default export.
 *
 * @public
 */
export const isSchemastoreConfig = (value: unknown): value is SchemastoreConfig =>
	typeof value === "object" && value !== null && (value as Record<PropertyKey, unknown>)[ConfigBrand] === true;
