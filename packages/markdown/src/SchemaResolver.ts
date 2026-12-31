/**
 * The `$schema` declaration a frontmatter block may carry: its four shapes, the functions that find and classify one,
 * the seam that resolves one to a schema, and the built-in resolver over a registry of named schemas.
 *
 * @packageDocumentation
 */

// The frontmatter $schema declaration contract and the registry-backed
// resolver. Dependency-free by design: this module imports `effect` only —
// the version grammar below is the X[.Y[.Z]] contract in ~30 lines, and
// `@effected/semver` was consciously declined as a peer so a consumer who
// never resolves declarations never loads anything for it.
//
// Its own module (not `MarkdownFrontmatter.ts`) for the same tree-shaking reason the
// codecs are free-standing: `MarkdownFrontmatter.ts` stays the lean composition seam,
// and the resolution machinery loads only when a consumer names it.
//
// Resolution is EXACT version-segment equality. Prefix resolution (`skill@2`
// selecting the highest registered `2.y.z`) is not offered.

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

/**
 * A `$schema` declaration referencing a schema by URL — any string containing
 * `://`.
 *
 * @remarks
 * Carried as data, never resolved in-package: the pure tier does no IO. An
 * external resolver implementing {@link SchemaResolver.SchemaResolver} may fetch
 * and interpret it.
 *
 * @public
 */
export class DeclarationByUrl extends Schema.TaggedClass<DeclarationByUrl>()("ByUrl", {
	/** The URL as written in the declaration. */
	url: Schema.String,
}) {}

/**
 * A `$schema` declaration referencing a schema by path — any string starting
 * `./`, `../` or `/` (a bundle- or file-relative reference).
 *
 * @remarks
 * Carried as data, never resolved in-package: the pure tier does no IO.
 *
 * @public
 */
export class DeclarationByPath extends Schema.TaggedClass<DeclarationByPath>()("ByPath", {
	/** The path as written in the declaration. */
	path: Schema.String,
}) {}

/**
 * A `$schema` declaration carrying an inline JSON-Schema-like document — the
 * declaration value is itself a mapping.
 *
 * @remarks
 * Carried as data: the kit deliberately ships no JSON Schema engine
 * (`@effected/json-schema` is off the roadmap), so an inline document is
 * interpretable only through an external resolver plugged into the
 * {@link SchemaResolver.SchemaResolver} seam.
 *
 * @public
 */
export class DeclarationInline extends Schema.TaggedClass<DeclarationInline>()("Inline", {
	/** The inline schema document, exactly as decoded from the frontmatter. */
	document: Schema.Unknown,
}) {}

/**
 * A `$schema` declaration referencing a registered schema by name — any other
 * string, with the committed `name[@version]` grammar.
 *
 * @remarks
 * The string splits at the **last** `@`, so a leading npm-style scope
 * survives: `@savvy/skill@2.1.0` is name `@savvy/skill`, version `2.1.0`.
 * The version grammar is `X[.Y[.Z]]` — one to three dot-separated
 * non-negative integers; no prerelease, no build metadata, no npm range
 * operators. The recorded cost: `@` in a name is reserved forever as the
 * version separator, except the leading scope `@`.
 *
 * @public
 */
export class DeclarationByName extends Schema.TaggedClass<DeclarationByName>()("ByName", {
	/** The name as written, scope included. */
	name: Schema.String,
	/** The version as written, when the declaration carries one. */
	version: Schema.optionalKey(Schema.String),
}) {}

/**
 * The classified `$schema` declaration union — the full grammar contract for
 * how a frontmatter block may self-describe its schema.
 *
 * @public
 */
export const Declaration = Schema.Union([DeclarationByUrl, DeclarationByPath, DeclarationInline, DeclarationByName]);

/**
 * The union of all classified `$schema` declaration shapes.
 *
 * @public
 */
export type Declaration = DeclarationByUrl | DeclarationByPath | DeclarationInline | DeclarationByName;

/**
 * Indicates that a `$schema` value does not classify: not a string or a
 * mapping, an empty string, or a name whose version segment falls outside the
 * committed `X[.Y[.Z]]` grammar.
 *
 * @public
 */
export class SchemaDeclarationInvalidError extends Schema.TaggedError<SchemaDeclarationInvalidError>()(
	"SchemaDeclarationInvalidError",
	{
		/** Why the value failed to classify. */
		reason: Schema.String,
		/** The offending value, preserved structurally. */
		value: Schema.Defect(),
	},
) {
	override get message(): string {
		return `invalid $schema declaration: ${this.reason}`;
	}
}

/**
 * Indicates that frontmatter data carries no `$schema` declaration where one
 * is required — the `requireDeclaration` strictness knob, or a registry
 * resolver that has nothing to dispatch on.
 *
 * @public
 */
export class SchemaDeclarationMissingError extends Schema.TaggedError<SchemaDeclarationMissingError>()(
	"SchemaDeclarationMissingError",
	{},
) {
	override get message(): string {
		return "the frontmatter data carries no $schema declaration";
	}
}

/**
 * Indicates that a declaration named a schema the resolver does not know —
 * an unregistered name, or a URL/path/inline declaration handed to the
 * name-keyed registry resolver.
 *
 * @public
 */
export class SchemaNameUnknownError extends Schema.TaggedError<SchemaNameUnknownError>()("SchemaNameUnknownError", {
	/** The declaration that failed to resolve, when one exists. */
	declaration: Schema.optionalKey(Declaration),
}) {
	override get message(): string {
		return "the $schema declaration names no registered schema";
	}
}

/**
 * Indicates that a declaration's name is registered but its version segments
 * match no registration exactly — distinct from {@link SchemaResolver.SchemaNameUnknownError}
 * by design, so a legal-but-unsatisfied partial version (`skill@2` against a
 * `skill@2.1.0` registration) is diagnosable as a version problem, not an
 * unknown schema.
 *
 * @public
 */
export class SchemaVersionUnresolvableError extends Schema.TaggedError<SchemaVersionUnresolvableError>()(
	"SchemaVersionUnresolvableError",
	{
		/** The registered name whose version could not be satisfied. */
		name: Schema.String,
		/** The requested version, when the declaration carried one. */
		version: Schema.optionalKey(Schema.String),
	},
) {
	override get message(): string {
		return this.version === undefined
			? `schema "${this.name}" is registered only with versions; the declaration carries none`
			: `schema "${this.name}" has no registration matching version "${this.version}" exactly`;
	}
}

/**
 * The union of everything declaration resolution can fail with.
 *
 * @public
 */
export type ResolveError = SchemaDeclarationMissingError | SchemaNameUnknownError | SchemaVersionUnresolvableError;

/**
 * The resolver seam: given a classified declaration **and** the whole decoded
 * frontmatter data, produce the schema to validate with, or fail typed.
 *
 * @remarks
 * The whole-data second argument is the dispatch seam: because a resolver
 * sees everything the frontmatter decoded to, it need not key on `$schema`
 * at all — an OKF resolver dispatches on OKF's `type` field with zero OKF
 * code in this package. `E` widens the error channel for custom resolvers;
 * the built-in registry resolver keeps it `never`.
 *
 * @public
 */
export interface SchemaResolver<E = never> {
	/** Resolve a declaration (possibly absent) against decoded frontmatter data. */
	readonly resolve: (
		declaration: Declaration | undefined,
		data: unknown,
	) => Effect.Effect<Schema.Top, ResolveError | E>;
}

// The committed version grammar: one to three dot-separated non-negative
// integer segments. Parsed to numbers so equality is numeric — "02.1.00" and
// "2.1.0" carry the same segments ("identically written" modulo integer
// value); leading zeros are legal, npm-style prerelease/build/range syntax is
// not.
const parseVersionSegments = (version: string): ReadonlyArray<number> | undefined => {
	if (!/^\d+(\.\d+){0,2}$/.test(version)) {
		return undefined;
	}
	return version.split(".").map((segment) => Number.parseInt(segment, 10));
};

/**
 * Classify a raw `$schema` value into the declaration union.
 *
 * @remarks
 * Total over its legal domain and typed on junk: a string containing
 * `://` is {@link SchemaResolver.DeclarationByUrl}; a string starting `./`, `../`
 * or `/` is {@link SchemaResolver.DeclarationByPath}; a mapping is
 * {@link SchemaResolver.DeclarationInline}; any other non-empty string is
 * {@link SchemaResolver.DeclarationByName} under the `name[@version]` grammar.
 * Everything else — and a name whose version falls outside `X[.Y[.Z]]` —
 * fails with {@link SchemaResolver.SchemaDeclarationInvalidError}.
 *
 * @param value - The raw `$schema` value from decoded frontmatter data.
 * @returns The classified declaration, or the typed classification error.
 *
 * @public
 */
export function classifyResult(value: unknown): Result.Result<Declaration, SchemaDeclarationInvalidError> {
	if (typeof value === "string") {
		if (value.length === 0) {
			return Result.fail(new SchemaDeclarationInvalidError({ reason: "the declaration is empty", value }));
		}
		if (value.includes("://")) {
			return Result.succeed(new DeclarationByUrl({ url: value }));
		}
		if (value.startsWith("./") || value.startsWith("../") || value.startsWith("/")) {
			return Result.succeed(new DeclarationByPath({ path: value }));
		}
		const separator = value.lastIndexOf("@");
		if (separator <= 0) {
			// No separator, or only the leading scope @ — the whole string is
			// the name.
			return Result.succeed(new DeclarationByName({ name: value }));
		}
		const name = value.slice(0, separator);
		const version = value.slice(separator + 1);
		if (parseVersionSegments(version) === undefined) {
			return Result.fail(
				new SchemaDeclarationInvalidError({
					reason: `version "${version}" is outside the X[.Y[.Z]] integer grammar`,
					value,
				}),
			);
		}
		return Result.succeed(new DeclarationByName({ name, version }));
	}
	if (Predicate.isObject(value)) {
		return Result.succeed(new DeclarationInline({ document: value }));
	}
	return Result.fail(
		new SchemaDeclarationInvalidError({ reason: "the declaration is neither a string nor a mapping", value }),
	);
}

/**
 * Extract and classify the `$schema` declaration from decoded frontmatter
 * data.
 *
 * @remarks
 * A lookup that can miss, so by default the success channel is an
 * `Option`: non-mapping data and a mapping without a `$schema` key both
 * carry no declaration and succeed with `Option.none()`, and the error
 * union is {@link SchemaResolver.SchemaDeclarationInvalidError} alone. Under
 * `requireDeclaration: true` the miss becomes a typed
 * {@link SchemaResolver.SchemaDeclarationMissingError} and the success is the bare
 * declaration, since it is statically always present. The two overloads
 * keep each caller's types honest: no `Option` to unwrap when the
 * declaration is required, no `SchemaDeclarationMissingError` to handle
 * when it is not. A present key is classified by
 * {@link SchemaResolver.classifyResult}, and its
 * {@link SchemaResolver.SchemaDeclarationInvalidError} propagates unchanged. Hand an
 * optional declaration to a {@link SchemaResolver.SchemaResolver} with
 * `Option.getOrUndefined`, since the seam takes the absent case as
 * `undefined`; a required one passes straight through.
 *
 * @param data - The decoded frontmatter data.
 * @param options - `requireDeclaration: true` makes a missing `$schema` a
 *   typed error and narrows the success to the declaration itself.
 * @returns The classified declaration under `requireDeclaration`;
 *   otherwise `Option.some` of it, or `Option.none()` when absent.
 *
 * @public
 */
export function declarationOfResult(
	data: unknown,
	options: { readonly requireDeclaration: true },
): Result.Result<Declaration, SchemaDeclarationInvalidError | SchemaDeclarationMissingError>;
/**
 * Extract and classify the `$schema` declaration, answering `Option.none()` when the data carries none.
 *
 * @public
 */
export function declarationOfResult(
	data: unknown,
	options?: { readonly requireDeclaration?: false },
): Result.Result<Option.Option<Declaration>, SchemaDeclarationInvalidError>;
export function declarationOfResult(
	data: unknown,
	options?: { readonly requireDeclaration?: boolean },
): Result.Result<
	Declaration | Option.Option<Declaration>,
	SchemaDeclarationInvalidError | SchemaDeclarationMissingError
> {
	const required = options?.requireDeclaration === true;
	if (!Predicate.isObject(data) || !Object.hasOwn(data, "$schema")) {
		return required ? Result.fail(new SchemaDeclarationMissingError()) : Result.succeed(Option.none());
	}
	const classified = classifyResult(data.$schema);
	return required ? classified : Result.map(classified, Option.some);
}

/**
 * The package's one built-in resolver: a name-keyed registry with
 * exact version-segment resolution.
 *
 * @remarks
 * Registration keys use the same `name[@version]` grammar as declarations
 * — carrying a concrete version or none — and are validated eagerly: a key
 * outside the grammar, or two keys whose version segments collide
 * numerically, throws at construction (programmer error, not input).
 *
 * Resolution is exact: a declaration resolves only against an identically
 * written registration (version segments compared numerically), a
 * versionless declaration only against a versionless registration, and a
 * legal-but-unsatisfied version fails with the dedicated
 * {@link SchemaResolver.SchemaVersionUnresolvableError}, distinct from
 * {@link SchemaResolver.SchemaNameUnknownError}. URL, path and inline declarations are
 * never resolvable here — those belong to external resolvers plugged into
 * the same seam. A registry cannot dispatch without a declaration, so an
 * absent one fails with {@link SchemaResolver.SchemaDeclarationMissingError}.
 *
 * @param registrations - Schemas keyed by `name[@version]`.
 * @returns The registry-backed resolver.
 *
 * @public
 */
export function fromRegistry(registrations: Readonly<Record<string, Schema.Top>>): SchemaResolver {
	// A real Map keyed by name: registration names are configuration, not
	// attacker data, but the prototype-pollution guard costs nothing here.
	const byName = new Map<string, { versionless?: Schema.Top; versions: Map<string, Schema.Top> }>();
	for (const [key, schema] of Object.entries(registrations)) {
		const classified = classifyResult(key);
		if (Result.isFailure(classified) || !(classified.success instanceof DeclarationByName)) {
			throw new Error(`SchemaResolver.fromRegistry: registration key "${key}" is outside the name[@version] grammar`);
		}
		const declaration = classified.success;
		const entry = byName.get(declaration.name) ?? { versions: new Map<string, Schema.Top>() };
		if (declaration.version === undefined) {
			if (entry.versionless !== undefined) {
				throw new Error(`SchemaResolver.fromRegistry: duplicate versionless registration for "${declaration.name}"`);
			}
			entry.versionless = schema;
		} else {
			const segments = parseVersionSegments(declaration.version);
			if (segments === undefined) {
				throw new Error(`SchemaResolver.fromRegistry: registration key "${key}" carries an illegal version`);
			}
			const canonical = segments.join(".");
			if (entry.versions.has(canonical)) {
				throw new Error(
					`SchemaResolver.fromRegistry: registrations for "${declaration.name}" collide on version ${canonical}`,
				);
			}
			entry.versions.set(canonical, schema);
		}
		byName.set(declaration.name, entry);
	}
	return {
		resolve: (declaration, _data) => {
			if (declaration === undefined) {
				return Effect.fail(new SchemaDeclarationMissingError());
			}
			if (!(declaration instanceof DeclarationByName)) {
				return Effect.fail(new SchemaNameUnknownError({ declaration }));
			}
			const entry = byName.get(declaration.name);
			if (entry === undefined) {
				return Effect.fail(new SchemaNameUnknownError({ declaration }));
			}
			if (declaration.version === undefined) {
				return entry.versionless === undefined
					? Effect.fail(new SchemaVersionUnresolvableError({ name: declaration.name }))
					: Effect.succeed(entry.versionless);
			}
			const segments = parseVersionSegments(declaration.version);
			const match = segments === undefined ? undefined : entry.versions.get(segments.join("."));
			return match === undefined
				? Effect.fail(new SchemaVersionUnresolvableError({ name: declaration.name, version: declaration.version }))
				: Effect.succeed(match);
		},
	};
}
