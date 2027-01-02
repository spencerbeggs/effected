// The authoring names whose call sites put a function of a schemastore module on the value itself:
// `HostedSchema.github(...)` beside `HostedSchema` the class, `DriftPolicy.rules(...)` beside `DriftPolicy` the type. The modules of `@effected/schemastore` hold the class and
// its functions as separate exports, so each is joined here under the one name a config file imports.

import * as CatalogEntries from "@effected/schemastore/CatalogEntry";
import type {
	AnnotationEdit,
	ChangeDecision,
	ChangeRules,
	Defaults as DriftOptions,
	Preset as DriftPreset,
	Tolerance as DriftTolerance,
	Verdict as DriftVerdict,
} from "@effected/schemastore/DriftPolicy";
import * as DriftPolicies from "@effected/schemastore/DriftPolicy";
import * as HostedSchemas from "@effected/schemastore/HostedSchema";
import * as KeywordFamilyNames from "@effected/schemastore/KeywordFamilies";
import type { WriteChange } from "@effected/schemastore/SchemaFile";
import * as SchemastoreVersions from "@effected/schemastore/SchemastoreVersion";
import * as SchemaTargets from "@effected/schemastore/SchemaTarget";
import type {
	CatalogUrls,
	InvalidSchemaVersionError,
	SchemaLayout,
	SchemaVersion,
} from "@effected/schemastore/SchemaVersioning";
import * as SchemaVersionings from "@effected/schemastore/SchemaVersioning";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import type * as Order from "effect/Order";
import type * as Result from "effect/Result";
import type * as Schema from "effect/Schema";

// Each signature is written out: `typeof make` would reach the built declarations as a name no entry exports.

// `HostedSchema` and `CatalogEntry` stay the classes themselves, so `instanceof`, a decode and a subclass work. Their
// functions are assigned to the class: a subclass or a wrapper would be another class than the one the functions build.

/**
 * A SchemaStore `catalog.json` entry: the class is the schema, and `assemble` builds one from a catalog identity and
 * its version labels.
 *
 * @public
 */
export const CatalogEntry: typeof CatalogEntries.CatalogEntry & {
	/** Assembles an entry from a catalog identity, deriving `url` and `versions`. */
	readonly assemble: (options: {
		readonly name: string;
		readonly description: string;
		readonly fileMatch: ReadonlyArray<string>;
		readonly baseUrl: string;
		readonly fileBaseName?: string;
		readonly versions?: ReadonlyArray<SchemaVersion>;
		readonly layout?: SchemaLayout;
		readonly appendVersion?: boolean;
		readonly current?: SchemaVersion;
	}) => CatalogEntries.CatalogEntry;
	/** The `fileMatch` hygiene lint over a list of patterns, for a caller that has no entry yet. */
	readonly lintFileMatch: (patterns: ReadonlyArray<string>) => ReadonlyArray<CatalogEntries.LintFinding>;
} = Object.assign(CatalogEntries.CatalogEntry, {
	assemble: CatalogEntries.make,
	lintFileMatch: CatalogEntries.lintFileMatch,
});

/**
 * A decoded or assembled `catalog.json` entry.
 *
 * @public
 */
export type CatalogEntry = CatalogEntries.CatalogEntry;

/**
 * Where a JSON Schema document is hosted and which version of it is current: the one value an application derives its
 * `$schema` URL from and hands to `defineSchemastore`, so the URL the code emits and the `$id` the tool writes cannot
 * disagree.
 *
 * @remarks
 * Build one with `github`, `schemastore` or `custom`. Each validates the identity and throws an `Error` naming what is
 * wrong with it.
 *
 * @example
 * ```ts
 * import { HostedSchema } from "@effected/plugin";
 *
 * const output = HostedSchema.github({ repo: "my-org/my-action", name: "output", versions: ["1.0"] });
 * console.log(output.$id);
 * // => "https://raw.githubusercontent.com/my-org/my-action/main/1.0/output-1.0.json"
 * ```
 *
 * @public
 */
export const HostedSchema: typeof HostedSchemas.HostedSchema & {
	/** A document served raw from a GitHub repository. */
	readonly github: (input: HostedSchemas.GitHubInput) => HostedSchemas.HostedSchema;
	/** A document published to SchemaStore. */
	readonly schemastore: (input: HostedSchemas.VersionsInput) => HostedSchemas.HostedSchema;
	/** A document served from any `https://` directory. */
	readonly custom: (input: HostedSchemas.CustomInput) => HostedSchemas.HostedSchema;
} = Object.assign(HostedSchemas.HostedSchema, {
	github: HostedSchemas.github,
	schemastore: HostedSchemas.schemastore,
	custom: HostedSchemas.custom,
});

/**
 * The hosted identity of one schema document.
 *
 * @public
 */
export type HostedSchema = HostedSchemas.HostedSchema;

/**
 * Which copy of `@effected/schemastore` produced a value: this package's own, or a separately installed one.
 *
 * @public
 */
export const SchemastoreVersion: {
	/** The version of the copy this package holds. */
	readonly current: string;
	/** The version stamped on a value, or `Option.none()` when it carries no stamp. */
	readonly of: (value: unknown) => Option.Option<string>;
} = { current: SchemastoreVersions.current, of: SchemastoreVersions.get };

/**
 * A type with no members: `SchemastoreVersion` is used through its functions, and no value has this type.
 *
 * @public
 */
export type SchemastoreVersion = Readonly<Record<never, never>>;

/**
 * Builds a schema publication target.
 *
 * @public
 */
export const SchemaTarget: {
	/** Builds an unversioned target. `name` is optional: only catalog naming reads it. */
	make(options: {
		readonly schema: Schema.Constraint;
		readonly $id: string;
		readonly name?: string;
		readonly path: string;
		readonly changes?: DriftTolerance;
		readonly jsonSchema?: Schema.ToJsonSchemaOptions;
		readonly rootAnnotations?: Readonly<Record<string, unknown>>;
	}): SchemaTargets.SchemaTarget;
	/** Builds a versioned target. `name` is required, because the file is named `<name>-<version>.json`. */
	make(options: {
		readonly schema: Schema.Constraint;
		readonly $id: string;
		readonly name: string;
		readonly path: string;
		readonly version: SchemaVersion | string;
		readonly changes?: DriftTolerance;
		readonly jsonSchema?: Schema.ToJsonSchemaOptions;
		readonly rootAnnotations?: Readonly<Record<string, unknown>>;
	}): SchemaTargets.SchemaTarget;
} = { make: SchemaTargets.make };

/**
 * One schema publication target: an Effect Schema with the identity and the path its document is written under.
 *
 * @public
 */
export type SchemaTarget = SchemaTargets.SchemaTarget;

/**
 * Decides what a build does with a change to a schema document, under the drift rules the schema is held to. Pure and
 * synchronous.
 *
 * @public
 */
export const DriftPolicy: {
	/** What a config gets when it says nothing: the `"semantic"` policy, and drift is an error. */
	readonly defaults: DriftOptions;
	/** The rules each preset names. */
	readonly presets: Readonly<Record<DriftPreset, ChangeRules>>;
	/** The rules a preset name or a partial spelling stands for, with what it leaves out taken from `base`. */
	readonly rules: (tolerance?: DriftTolerance, base?: ChangeRules) => ChangeRules;
	/** `rules` with every change of the given kinds written instead of bumped or refused. */
	readonly allow: (rules: ChangeRules, kinds: ReadonlyArray<"annotations" | "contract">) => ChangeRules;
	/** The preset whose rules equal `rules`, if there is one. */
	readonly presetOf: (rules: ChangeRules) => Option.Option<DriftPreset>;
	/** The action one change calls for, with the next version when that action is a bump. */
	readonly decide: (
		input: {
			readonly change: WriteChange;
			readonly version?: SchemaVersion;
			readonly annotationEdits?: ReadonlyArray<AnnotationEdit>;
		},
		rules: ChangeRules,
	) => ChangeDecision;
	/** `"write"` when `decide` answers `"write"`, else `"drift"`. */
	readonly classify: (
		input: {
			readonly change: WriteChange;
			readonly version?: SchemaVersion;
			readonly annotationEdits?: ReadonlyArray<AnnotationEdit>;
		},
		rules: ChangeRules,
	) => DriftVerdict;
} = {
	defaults: DriftPolicies.defaults,
	presets: DriftPolicies.presets,
	rules: DriftPolicies.rules,
	allow: DriftPolicies.allow,
	presetOf: DriftPolicies.presetOf,
	decide: DriftPolicies.decide,
	classify: DriftPolicies.classify,
};

/**
 * A type with no members: `DriftPolicy` is used through its functions, and no value has this type.
 *
 * @public
 */
export type DriftPolicy = Readonly<Record<never, never>>;

/**
 * The declared non-standard keyword families, and the predicate that recognises them.
 *
 * @public
 */
export const KeywordFamilies: {
	/** The schema of a family name. */
	readonly Family: Schema.Literals<readonly ["vscode", "taplo", "tombi", "intellij", "ai"]>;
	/** The family a keyword belongs to, or `Option.none()` for any other keyword. */
	readonly familyOf: (key: string) => Option.Option<KeywordFamilyNames.Family>;
	/** Whether a keyword belongs to a declared family. */
	readonly isDeclared: (key: string) => boolean;
} = {
	Family: KeywordFamilyNames.Family,
	familyOf: KeywordFamilyNames.familyOf,
	isDeclared: KeywordFamilyNames.isDeclared,
};

/**
 * A type with no members: `KeywordFamilies` is used through its functions, and no value has this type.
 *
 * @public
 */
export type KeywordFamilies = Readonly<Record<never, never>>;

/**
 * Version labels, their order, and the file names and URLs derived from them.
 *
 * @public
 */
export const SchemaVersioning: {
	/** Parses a version label, synchronously. */
	readonly parseResult: (input: string) => Result.Result<SchemaVersion, InvalidSchemaVersionError>;
	/** Parses a version label in an effect, under a span. */
	readonly parse: (input: string) => Effect.Effect<SchemaVersion, InvalidSchemaVersionError>;
	/** SemVer precedence over version labels. */
	readonly Order: Order.Order<SchemaVersion>;
	/** The highest label, or `Option.none()` for an empty list. */
	readonly latest: (versions: ReadonlyArray<SchemaVersion>) => Option.Option<SchemaVersion>;
	/** Whether a label has no prerelease, so that a contract change has a version to bump. */
	readonly isPinned: (version: SchemaVersion) => boolean;
	/** How many numeric components a label spells. */
	readonly components: (version: SchemaVersion) => 1 | 2 | 3;
	/** The label to publish after a change: a contract change bumps a pinned label, and anything else keeps it. */
	readonly next: (current: SchemaVersion, change: WriteChange) => SchemaVersion;
	/** Whether a name can be a schema's file base name: no separators and no whitespace. */
	readonly isSimpleName: (name: string) => boolean;
	/** The file name of a schema document. `appendVersion: false` needs the `"versioned"` layout. */
	readonly fileName: (
		name: string,
		version?: SchemaVersion,
		layout?: SchemaLayout,
		options?: { readonly appendVersion?: boolean },
	) => string;
	/** The URL a schema document is served at: `baseUrl` joined with `fileName`. */
	readonly schemaUrl: (
		baseUrl: string,
		name: string,
		version?: SchemaVersion,
		layout?: SchemaLayout,
		options?: { readonly appendVersion?: boolean },
	) => string;
	/** The `url` and `versions` of a catalog entry. */
	readonly catalogUrls: (options: {
		readonly baseUrl: string;
		readonly name: string;
		readonly versions?: ReadonlyArray<SchemaVersion>;
		readonly layout?: SchemaLayout;
		readonly appendVersion?: boolean;
		readonly current?: SchemaVersion;
	}) => CatalogUrls;
} = {
	parseResult: SchemaVersionings.parseResult,
	parse: SchemaVersionings.parse,
	Order: SchemaVersionings.Order,
	latest: SchemaVersionings.latest,
	isPinned: SchemaVersionings.isPinned,
	components: SchemaVersionings.components,
	next: SchemaVersionings.next,
	isSimpleName: SchemaVersionings.isSimpleName,
	fileName: SchemaVersionings.fileName,
	schemaUrl: SchemaVersionings.schemaUrl,
	catalogUrls: SchemaVersionings.catalogUrls,
};

/**
 * A type with no members: `SchemaVersioning` is used through its functions, and no value has this type.
 *
 * @public
 */
export type SchemaVersioning = Readonly<Record<never, never>>;
