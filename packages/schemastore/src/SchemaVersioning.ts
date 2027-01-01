import * as SemVer from "@effected/semver/SemVer";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
// Type-only: erased at emit, so `SchemaVersioning` keeps its zero runtime edges
// and stays pure. The classification vocabulary belongs to `SchemaFile`.
import type { WriteChange } from "./SchemaFile.js";

// Version labels are 1–3 dot-separated SemVer-numeric components, optional
// prerelease, no build metadata — matching SchemaStore's own corpus
// (`agripparc-1.2.json` and its like) rather than a fixed three-component
// SemVer. The label round-trips verbatim into file names, schema URLs and
// catalog `versions` keys; only the ORDERING key (see `orderingKey` below)
// pads the missing components, and only for comparison — never for what is
// written anywhere.
//
// The file-name CONVENTION stays SchemaStore's (`<name>-<version>.json`,
// per its CONTRIBUTING guide); only the label grammar is validated here.
//
// Build metadata (`+build`) is rejected: it is hostile in a URL, and SemVer
// precedence IGNORES it, so two labels differing only in build would compare
// equal and both claim to be the latest version.

// The label grammar: 1–3 dot-separated non-negative integers (no leading
// zeros, no leading `v`, no whitespace), an optional SemVer prerelease, no
// build metadata. The label itself is preserved verbatim — it is the file
// name and the URL — and only the ORDERING key is padded to full SemVer.
const LABEL = /^(0|[1-9]\d*)(?:\.(0|[1-9]\d*)){0,2}(-[0-9A-Za-z.-]+)?$/;

interface SplitLabel {
	readonly core: ReadonlyArray<string>;
	readonly prerelease: string;
}

const split = (input: string): SplitLabel | undefined => {
	if (!LABEL.test(input)) {
		return undefined;
	}
	const dash = input.indexOf("-");
	const core = dash === -1 ? input : input.slice(0, dash);
	const prerelease = dash === -1 ? "" : input.slice(dash);
	return { core: core.split("."), prerelease };
};

/** Pad a 1–3 component core to `major.minor.patch` so SemVer can order it. */
const padded = (parts: SplitLabel): string => `${[...parts.core, "0", "0"].slice(0, 3).join(".")}${parts.prerelease}`;

const isVersionLabel = (input: string): boolean => {
	const parts = split(input);
	if (parts === undefined) {
		return false;
	}
	const parsed = SemVer.parseResult(padded(parts));
	return Result.isSuccess(parsed) && parsed.success.build.length === 0;
};

/**
 * Indicates that a string is not a valid SchemaStore version label.
 *
 * Raised by {@link SchemaVersioning.parse}.
 *
 * @public
 */
export class InvalidSchemaVersionError extends Schema.TaggedError<InvalidSchemaVersionError>()(
	"InvalidSchemaVersionError",
	{
		/** The raw input string that failed to parse. */
		input: Schema.String,
	},
) {
	override get message(): string {
		return `Invalid schema version label: "${this.input}"`;
	}
}

/**
 * A schema version label: a branded string holding one, two or three
 * dot-separated numeric components — `major`, `major.minor` or
 * `major.minor.patch` — with an optional SemVer prerelease. Build metadata
 * is rejected (see below).
 *
 * This matches SchemaStore's own corpus, which commonly uses partial labels
 * like `agripparc-1.2.json`. The label is preserved VERBATIM — it is the
 * file name and the URL — and a missing component is read as zero only for
 * ordering (see {@link SchemaVersioning.Order}), never rewritten into the
 * label itself.
 *
 * @public
 */
export const SchemaVersion = Schema.String.check(
	Schema.makeFilter((value) =>
		isVersionLabel(value) ? undefined : "must be a major, major.minor or major.minor.patch version label",
	),
).pipe(Schema.brand("SchemaVersion"));

/**
 * The type of a validated SchemaStore version label.
 *
 * @public
 */
export type SchemaVersion = typeof SchemaVersion.Type;

// A validated label may have fewer than three components; ordering pads the
// missing ones to zero so `1`, `1.0` and `1.0.0` compare equal.
const orderingKey = (label: SchemaVersion): SemVer.SemVer => {
	const parts = split(label);
	const result = parts === undefined ? undefined : SemVer.parseResult(padded(parts));
	if (result === undefined || Result.isFailure(result)) {
		// Unreachable for a validated label: the brand's filter IS this parse.
		throw new Error(`SchemaVersion ordering invariant violated for label "${label}"`);
	}
	return result.success;
};

// A contract change suggests the NEXT label a reader would expect: a MINOR
// bump, preserving the component count the author chose. `DocumentDiff`
// cannot tell an added optional property from a removed required one, so
// the suggestion's job is to be strictly greater and conspicuous, not to
// encode SemVer compatibility — the author bumps MAJOR by hand when they
// know the change is breaking. On a one-component label the only axis IS
// major (`1` → `2`).
//
// `SemVer.make` bounds every component at `Number.MAX_SAFE_INTEGER`, so a bump
// past the ceiling fails its schema with a bare "Schema validation failed" that
// names neither the label nor the limit. Re-throw the module's own invariant
// instead, so the label that ran out of room is visible in the message.
const bumpNext = (current: SchemaVersion, parsed: SemVer.SemVer, components: 1 | 2 | 3): string => {
	try {
		const bumped = components === 1 ? parsed.bump.major() : parsed.bump.minor();
		const full = [bumped.major, bumped.minor, bumped.patch];
		return full.slice(0, components).join(".");
	} catch (cause) {
		throw new Error(
			`SchemaVersion bump invariant violated: "${current}" cannot be bumped past Number.MAX_SAFE_INTEGER (${Number.MAX_SAFE_INTEGER})`,
			{ cause },
		);
	}
};

const assertSimpleName = (name: string): void => {
	if (!SchemaVersioning.isSimpleName(name)) {
		throw new Error(`Schema name must be a non-empty simple file base name, got "${name}"`);
	}
};

// A manual trailing-slash trim rather than `/\/+$/`: the regex form
// backtracks polynomially on adversarial all-slash inputs (CodeQL
// js/polynomial-redos), and baseUrl is library input.
const joinUrl = (baseUrl: string, file: string): string => {
	let end = baseUrl.length;
	while (end > 0 && baseUrl.charCodeAt(end - 1) === 47) {
		end -= 1;
	}
	return `${baseUrl.slice(0, end)}/${file}`;
};

/**
 * Where a versioned document sits relative to its base: `flat` is
 * `<name>-<version>.json` (the only shape SchemaStore serves), `versioned`
 * nests it as `<version>/<name>-<version>.json` — or, with `appendVersion`
 * off, `<version>/<name>.json`, the directory alone carrying the label. An
 * unversioned document is `<name>.json` under either.
 *
 * @public
 */
export type SchemaLayout = "flat" | "versioned";

/**
 * Options for {@link SchemaVersioning.fileName}, which {@link SchemaVersioning.schemaUrl} takes too.
 *
 * @public
 */
export interface FileNameOptions {
	/**
	 * Whether a versioned file name carries the `-<version>` suffix. Defaults
	 * to `true`. `false` leaves the version directory alone to name the file,
	 * which only the `"versioned"` layout can do.
	 */
	readonly appendVersion?: boolean;
}

/**
 * The `url`/`versions` half of a catalog entry, as assembled by
 * {@link SchemaVersioning.catalogUrls}.
 *
 * @public
 */
export interface CatalogUrls {
	/** The catalog `url` — the unversioned file, or the latest versioned file. */
	readonly url: string;
	/**
	 * The versioned catalog's `versions` map (label → url), inserted in
	 * ascending version order.
	 *
	 * A bare-major label (`"2"`) is array-index-like, so JavaScript
	 * enumerates it FIRST regardless of insertion order — the serialized
	 * order of such a key is therefore not meaningful. A two- or
	 * three-component label is never integer-like and keeps insertion order
	 * through serialization.
	 */
	readonly versions?: Readonly<Record<string, string>>;
}

/**
 * Both SchemaStore catalog modes as pure derivations: unversioned (a plain
 * `name.json` file, `url` only) and versioned (`name-<version>.json` files
 * — SchemaStore's own suffix convention — a `versions` map, and `url`
 * pointing at the latest version).
 *
 * Version labels are 1–3 dot-separated numeric components with an optional
 * prerelease; ordering reads a missing component as zero and otherwise
 * follows plain SemVer precedence: `1.10` above `1.9`, `2.0.0-beta` below
 * `2.0.0`.
 *
 * @public
 */
export class SchemaVersioning {
	private constructor() {}

	/**
	 * Parses a version label. Pure and synchronous — the primitive form;
	 * {@link SchemaVersioning.parse} is the same check behind a span.
	 */
	static parseResult(input: string): Result.Result<SchemaVersion, InvalidSchemaVersionError> {
		return isVersionLabel(input)
			? Result.succeed(input as SchemaVersion)
			: Result.fail(InvalidSchemaVersionError.make({ input }));
	}

	/**
	 * Effect form of {@link SchemaVersioning.parseResult}, adding only the
	 * `SchemaVersioning.parse` span. Defined in terms of the `Result`
	 * primitive — synchronous callers can use that variant directly.
	 */
	static readonly parse = Effect.fn("effected.schemastore.SchemaVersioning.parse")(
		(input: string): Effect.Effect<SchemaVersion, InvalidSchemaVersionError> =>
			Effect.fromResult(SchemaVersioning.parseResult(input)),
		SpanSeal.seal,
	);

	/**
	 * `Order` instance over version labels: plain SemVer precedence.
	 * `1.10.0` sorts above `1.9.0` (numeric, not lexical) and `2.0.0-beta`
	 * below `2.0.0` (prerelease precedence).
	 */
	static readonly Order: Order.Order<SchemaVersion> = Order.make((a, b) =>
		SemVer.Order(orderingKey(a), orderingKey(b)),
	);

	/**
	 * The highest version label by {@link SchemaVersioning.Order}, or
	 * `Option.none()` for an empty collection.
	 */
	static latest(versions: ReadonlyArray<SchemaVersion>): Option.Option<SchemaVersion> {
		return versions.length === 0
			? Option.none()
			: Option.some(versions.reduce((max, v) => (SchemaVersioning.Order(v, max) > 0 ? v : max)));
	}

	/**
	 * Whether a label names a pinned, published document — i.e. it is NOT a
	 * prerelease. SemVer §9 makes a prerelease's own instability explicit, so
	 * a contract change inside one is not a break for anyone.
	 *
	 * ONE predicate consumed by two policies so they cannot drift:
	 * `DriftPolicy.decide`, which `SchemaPipeline`'s `drift: "enforce"` guard
	 * answers from (only a pinned target can `bump`; a prerelease's bump is a
	 * refusal) and {@link SchemaVersioning.next}
	 * (a non-pinned label is not bumped). If the two used different tests, a
	 * caller could be refused a write AND told to keep the same label — a
	 * deadlock.
	 */
	static isPinned(version: SchemaVersion): boolean {
		return orderingKey(version).prerelease.length === 0;
	}

	/**
	 * The number of dot-separated numeric components in a label's core:
	 * `1` for `"1"` (or `"1-beta"`), `2` for `"1.2"`, `3` for `"1.2.3"`.
	 */
	static components(version: SchemaVersion): 1 | 2 | 3 {
		const parts = split(version);
		if (parts === undefined) {
			// Unreachable for a validated label: the brand's filter IS this parse.
			throw new Error(`SchemaVersion components invariant violated for label "${version}"`);
		}
		return parts.core.length as 1 | 2 | 3;
	}

	/**
	 * The version label a change classification calls for. Pure and
	 * synchronous; total over validated labels — a non-label input is a wiring
	 * bug and dies as a defect, the same as {@link SchemaVersioning.Order}.
	 *
	 * - `change !== "contract"` (`"none"`, `"annotations"`, `"created"`) →
	 *   `current`. A created file has no predecessor to break; an annotation
	 *   change is transparently replaceable (`DocumentDiff`).
	 * - `current` is not pinned (a prerelease) → `current`. A prerelease
	 *   declares its own instability; `DriftPolicy.decide`, behind the
	 *   pipeline's `drift: "enforce"` guard, uses the same
	 *   {@link SchemaVersioning.isPinned}, so the gate
	 *   and the bump agree.
	 * - otherwise → a MINOR bump, preserving the component count
	 *   ({@link SchemaVersioning.components}): `1.2.3` → `1.3.0`, `1.2` →
	 *   `1.3`, `0.4` → `0.5`. On a one-component label the only axis IS
	 *   major: `1` → `2`.
	 *
	 * The bump's job is to be strictly greater and conspicuous, NOT to encode
	 * SemVer compatibility: `DocumentDiff` cannot tell an added optional
	 * property from a removed required one, so every contract change reads as
	 * breaking — the author bumps MAJOR by hand when they know the change is
	 * breaking. Each label is its own file and URL, so an over-bump costs a
	 * file; an under-bump would overwrite a pinned document. `next` never
	 * introduces a prerelease from a stable input.
	 *
	 * A component that would be bumped past `Number.MAX_SAFE_INTEGER` cannot be
	 * represented, and throws this module's explicit invariant `Error` naming
	 * the label and the ceiling rather than `SemVer.make`'s bare schema failure.
	 */
	static next(current: SchemaVersion, change: WriteChange): SchemaVersion {
		if (change !== "contract" || !SchemaVersioning.isPinned(current)) {
			return current;
		}
		const label = bumpNext(current, orderingKey(current), SchemaVersioning.components(current));
		const reparsed = SchemaVersioning.parseResult(label);
		if (Result.isFailure(reparsed)) {
			// Unreachable: a bump of a validated label resets prerelease and
			// build, so the result re-parses under the same grammar.
			throw new Error(`SchemaVersion bump invariant violated: "${current}" bumped to "${label}"`);
		}
		return reparsed.success;
	}

	/**
	 * Whether a name is a simple file base name — non-empty, no path
	 * separators, no whitespace — the rule every schema name is held to
	 * ({@link SchemaVersioning.fileName} throws on anything else; `defineConfig`
	 * rejects a schema key the same way). One predicate so the two cannot drift.
	 */
	static isSimpleName(name: string): boolean {
		return name.length > 0 && !/[/\\\s]/.test(name);
	}

	/**
	 * Derives the schema file name for a catalog name: `name.json`
	 * unversioned, `name-<version>.json` versioned under the `"flat"`
	 * layout (the default and the only shape SchemaStore serves), or
	 * `<version>/name-<version>.json` under `"versioned"` — `<version>/name.json`
	 * when `appendVersion` is `false`, which only the versioned layout can
	 * carry (under `"flat"` two versions would share one file name, so that
	 * combination throws).
	 *
	 * The name must be a simple file base name (no separators, no
	 * whitespace); anything else is a wiring mistake and throws.
	 */
	static fileName(
		name: string,
		version?: SchemaVersion,
		layout: SchemaLayout = "flat",
		options?: FileNameOptions,
	): string {
		assertSimpleName(name);
		const appendVersion = options?.appendVersion ?? true;
		if (!appendVersion && layout !== "versioned") {
			throw new Error(
				`appendVersion: false requires the "versioned" layout; under "${layout}" every version of "${name}" would share one file name`,
			);
		}
		if (version === undefined) {
			return `${name}.json`;
		}
		const file = appendVersion ? `${name}-${version}.json` : `${name}.json`;
		return layout === "versioned" ? `${version}/${file}` : file;
	}

	/**
	 * The canonical URL a schema file is hosted at: `baseUrl` joined with
	 * {@link SchemaVersioning.fileName}.
	 */
	static schemaUrl(
		baseUrl: string,
		name: string,
		version?: SchemaVersion,
		layout: SchemaLayout = "flat",
		options?: FileNameOptions,
	): string {
		return joinUrl(baseUrl, SchemaVersioning.fileName(name, version, layout, options));
	}

	/**
	 * Assembles the `url`/`versions` half of a catalog entry.
	 *
	 * Omitting `versions` selects the unversioned mode (`url` only,
	 * pointing at the plain `name.json`). Providing them selects the
	 * versioned mode: the `versions` map carries every label, and `url`
	 * points at `current` (default: the newest label under
	 * {@link SchemaVersioning.Order}). An **empty** `versions` array is
	 * a contradiction (versioned mode with no versions) and throws — pass
	 * `undefined` for the unversioned mode. `current`, when given, must
	 * compare equal under {@link SchemaVersioning.Order} to a member of
	 * `versions` or this throws; `url` is built from that member's own
	 * spelling (the `versions` map's key), not from the `current` argument
	 * verbatim — so a differently-spelled equivalent (`"1.2"` matching a
	 * `"1.2.0"` member) still points `url` at the same file the map does.
	 *
	 * `layout` (default `"flat"`) and `appendVersion` (default `true`) are
	 * forwarded to every URL derivation, so `"versioned"` nests every map
	 * value and `url` under its own version directory, with or without the
	 * `-<version>` file suffix.
	 *
	 * Labels are inserted in ascending {@link SchemaVersioning.Order}; see
	 * {@link CatalogUrls.versions} for why a bare-major key's serialized
	 * position is not meaningful.
	 */
	static catalogUrls(options: {
		readonly baseUrl: string;
		readonly name: string;
		readonly versions?: ReadonlyArray<SchemaVersion>;
		readonly layout?: SchemaLayout;
		readonly appendVersion?: boolean;
		readonly current?: SchemaVersion;
	}): CatalogUrls {
		const { baseUrl, name, versions } = options;
		const layout = options.layout ?? "flat";
		const appendVersion = options.appendVersion ?? true;
		if (versions === undefined) {
			return { url: SchemaVersioning.schemaUrl(baseUrl, name, undefined, layout, { appendVersion }) };
		}
		if (versions.length === 0) {
			throw new Error(
				`catalogUrls received an empty versions array for "${name}": pass undefined for the unversioned mode`,
			);
		}
		const ascending = [...versions].sort(SchemaVersioning.Order);
		const map: Record<string, string> = {};
		for (const version of ascending) {
			map[version] = SchemaVersioning.schemaUrl(baseUrl, name, version, layout, { appendVersion });
		}
		const newest = ascending[ascending.length - 1] as SchemaVersion;
		const requested = options.current ?? newest;
		const current = ascending.find((v) => SchemaVersioning.Order(v, requested) === 0);
		if (current === undefined) {
			throw new Error(`catalogUrls: current "${requested}" is not one of the versions of "${name}"`);
		}
		return { url: SchemaVersioning.schemaUrl(baseUrl, name, current, layout, { appendVersion }), versions: map };
	}
}
