// The corepack pin triple `<name>@<version>[+<integrity>]` as a first-class
// schema — e.g. `pnpm@11.17.0+sha512.abc…`. `@effected/package-json`'s
// `PackageManager.FromString` binds the same grammar to the `packageManager`
// field; this module gives the triple itself a reusable home beside the
// dependency vocabulary that lives here (`IntegrityHash`, `DependencySpecifier`).
//
// The one load-bearing grammar rule: the FIRST `+` after the version always
// begins the integrity component. A pin's version NEVER carries semver build
// metadata — `pnpm@11.17.0+sha512.abc` is version `11.17.0` plus integrity
// `sha512.abc`, and a malformed tail after a `+` is a typed failure, never a
// fallback to build-metadata parsing.

import * as SemVer from "@effected/semver/SemVer";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { CorepackIntegrityHash } from "./IntegrityHash.js";

/**
 * Indicates that a string could not be parsed as a corepack package-manager
 * pin (`<name>@<version>[+<integrity>]`).
 *
 * Raised by {@link PackageManagerPin.parse} and
 * {@link PackageManagerPin.parseResult}; the decode direction of
 * {@link PackageManagerPin.FromString} reports the same failure through a
 * generic `Schema` parse error carrying the same message. The offending string
 * is preserved on `input`; `reason` says which component failed.
 *
 * @public
 */
export class InvalidPackageManagerPinError extends Schema.TaggedError<InvalidPackageManagerPinError>()(
	"InvalidPackageManagerPinError",
	{
		/** The raw input string that failed validation. */
		input: Schema.String,
		/**
		 * Which component of the pin failed: `format` (no `@` separator at all),
		 * `name` (not one of the three supported package managers), `version` (not
		 * an exact SemVer 2.0.0 version — ranges, partial versions and dist-tags
		 * all land here), or `integrity` (the tail after `+` is not a corepack
		 * `<algo>.<hex>` hash).
		 */
		reason: Schema.Literals(["format", "name", "version", "integrity"]),
	},
) {
	override get message(): string {
		return this.reason === "format"
			? `Invalid package-manager pin "${this.input}": expected <name>@<version>[+<integrity>]`
			: this.reason === "name"
				? `Invalid package-manager pin "${this.input}": name must be one of npm, pnpm, bun`
				: this.reason === "version"
					? `Invalid package-manager pin "${this.input}": version must be an exact SemVer version (ranges, partial versions and dist-tags are not pinnable)`
					: `Invalid package-manager pin "${this.input}": integrity must be a corepack <algo>.<hex> hash`;
	}
}

/**
 * The three package managers a pin can name: npm, pnpm and bun.
 *
 * @remarks
 * Structurally identical to `@effected/workspaces`' `PackageManagerName` and
 * `@effected/commands`' `Launcher`, and assigns freely to both. It is
 * deliberately a mirror, not an import: either edge would point from this
 * package at a downstream consumer and invert the dependency direction.
 *
 * **This three-literal set is narrower than the `packageManager` manifest field,
 * and the difference is deliberate.** `@effected/package-json`'s
 * `PackageManager` parses the identical `<name>@<version>[+<integrity>]`
 * grammar with the same strict version and the same shared corepack integrity,
 * but accepts any `[a-z]+` name, because a field model reads manifests it did
 * not write. This schema is the kit's *provisioning* vocabulary: a pin names
 * something the kit is prepared to install and run, so the set is closed by
 * what the kit supports rather than by what a manifest may contain. The two
 * name grammars are the one place the schemas diverge; see the field model's
 * remarks for the evidence behind the latitude.
 *
 * Worth knowing while reading corepack's own source: corepack's `parseSpec`
 * (`specUtils.ts`) throws `Unsupported package manager specification` for
 * `bun`. `bun` is in this set anyway — the kit provisions bun directly, not
 * through corepack — which is exactly why the set is stated in kit terms and
 * not copied from corepack; a manager corepack runs that the kit does not
 * support fails here with `reason: "name"`.
 *
 * @public
 */
export const PackageManagerPinName = Schema.Literals(["npm", "pnpm", "bun"]);

/**
 * The decoded type of {@link (PackageManagerPinName:variable)}:
 * `"npm" | "pnpm" | "bun"`.
 *
 * @public
 */
export type PackageManagerPinName = typeof PackageManagerPinName.Type;

const isPinName = (value: string): value is PackageManagerPinName =>
	value === "npm" || value === "pnpm" || value === "bun";

// A pin's version is an exact SemVer version with NO build metadata: the pin
// grammar cannot express it (the first `+` always begins the integrity), so a
// constructed version carrying build identifiers would encode to a string that
// re-parses differently. Rejecting it at the field keeps decode/encode sound.
const pinVersion = SemVer.SemVer.pipe(
	Schema.check(
		Schema.makeFilter((version: SemVer.SemVer) =>
			version.build.length === 0 ? undefined : "Expected a version without build metadata",
		),
	),
);

// The version-position grammar, one object: `PackageManagerPin.VersionString`
// exports it and `parseResult` rules with this guard over it, built once.
const versionString: Schema.String = SemVer.PinnableVersionString;
const isPinVersion = Schema.is(versionString);

/**
 * How {@link PackageManagerPin.installArguments} should install.
 *
 * @public
 */
export interface PackageManagerInstallArgumentsOptions {
	/**
	 * `frozen` installs exactly what the lockfile records and fails when it is
	 * out of date; `update` may write the lockfile.
	 */
	readonly mode: "frozen" | "update";
	/** Skip every lifecycle script, the project's own included. Absent or `false` leaves the project's setting alone. */
	readonly ignoreScripts?: boolean | undefined;
}

/**
 * A corepack package-manager pin: the `<name>@<version>[+<integrity>]` triple
 * (e.g. `pnpm@11.17.0+sha512.abc…`), independent of any `package.json` field.
 *
 * `version` is an exact `@effected/semver` `SemVer.SemVer` — prerelease versions are
 * pinnable (`pnpm@10.0.0-rc.1` is a valid pin), ranges, partial versions and
 * dist-tags are not, and build metadata is impossible by grammar: the first
 * `+` after the version always begins the integrity component, so
 * `pnpm@11.17.0+sha512.abc` is version `11.17.0` plus integrity `sha512.abc`,
 * never version `11.17.0+sha512.abc`. `integrity`, when present, is an
 * {@link (IntegrityHash:variable)} restricted to the corepack `<algo>.<hex>`
 * form.
 *
 * A consequence worth stating loudly: a version tail that is valid **semver
 * build metadata but not a corepack integrity** — `pnpm@10.20.0+deadbeef`,
 * say — is intentionally outside the pin grammar and fails with
 * `reason: "integrity"`. Build-metadata-carrying versions are not pinnable by
 * design; the `+` position is spoken for.
 *
 * @example
 * ```ts
 * import { PackageManagerPin } from "@effected/npm";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const pin = yield* PackageManagerPin.parse("pnpm@11.17.0+sha512.deadbeef");
 *   return [pin.name, pin.version.toString(), pin.integrity] as const;
 * });
 *
 * console.log(Effect.runSync(program));
 * // => ["pnpm", "11.17.0", "sha512.deadbeef"]
 * ```
 *
 * @public
 */
export class PackageManagerPin extends Schema.Class<PackageManagerPin>("PackageManagerPin")({
	/** The package-manager name (`npm`, `pnpm` or `bun`). */
	name: PackageManagerPinName,
	/**
	 * The exact pinned version. Never carries build metadata — the pin grammar
	 * cannot express it (see the class remarks), and a version constructed with
	 * build identifiers is rejected at construction.
	 */
	version: pinVersion,
	/**
	 * The optional integrity hash (e.g. `sha512.abc…`):
	 * {@link (CorepackIntegrityHash:variable)}, the shared restriction of the
	 * `IntegrityHash` brand to the corepack `<algo>.<hex>` form. Absent when the
	 * pin carries no `+<integrity>` tail — never present-but-`undefined`.
	 */
	integrity: Schema.optionalKey(CorepackIntegrityHash),
}) {
	/**
	 * Schema transformation between the `<name>@<version>[+<integrity>]` string
	 * and a {@link PackageManagerPin}. Decoding parses via
	 * {@link PackageManagerPin.parseResult} (the three surfaces share one
	 * grammar and cannot diverge); encoding prints the canonical pin string.
	 */
	static readonly FromString: Schema.Codec<PackageManagerPin, string> = Schema.String.pipe(
		Schema.decodeTo(
			Schema.instanceOf(PackageManagerPin),
			SchemaTransformation.transformEffect({
				decode: (input: string) => {
					const parsed = PackageManagerPin.parseResult(input);
					return Result.isSuccess(parsed)
						? Effect.succeed(parsed.success)
						: Effect.fail(new SchemaIssue.InvalidValue({ message: parsed.failure.message }, input));
				},
				encode: (pin: PackageManagerPin) => Effect.succeed(pin.toString()),
			}),
		),
	);

	/**
	 * The exact-version grammar of a pin's version position, as a plain-string
	 * schema: an exact SemVer 2.0.0 version with no build metadata and no
	 * surrounding whitespace. Leading zeros (`012.0.0`, `12.0.0-rc.01`),
	 * ranges, partial versions, dist-tags and build metadata are refused.
	 *
	 * @remarks
	 * This is the schema {@link PackageManagerPin.parseResult} rules the version
	 * substring with, and it is `@effected/semver`'s
	 * `SemVer.PinnableVersionString` by identity, not a copy. A consumer that
	 * decodes a version before building a pin from it (an action input, a
	 * config field) decodes with this schema, so what it accepts is exactly what
	 * the pin parser accepts. The decoded type stays `string`; decode a
	 * {@link PackageManagerPin} with {@link PackageManagerPin.FromString} when
	 * the parsed components are wanted. The grammar is a parser, not a regular
	 * expression, so no pattern is exported.
	 *
	 * @example
	 * ```ts
	 * import { PackageManagerPin } from "@effected/npm";
	 * import { Schema } from "effect";
	 *
	 * const isPinVersion = Schema.is(PackageManagerPin.VersionString);
	 * isPinVersion("12.0.0"); // => true
	 * isPinVersion("012.0.0"); // => false
	 * ```
	 */
	static readonly VersionString: Schema.String = versionString;

	/**
	 * Parse a corepack pin string, synchronously, returning a `Result` instead
	 * of an `Effect`.
	 *
	 * The first `+` after the version always begins the integrity component: a
	 * pin's version never carries semver build metadata, and a malformed tail
	 * after a `+` fails with `reason: "integrity"` rather than falling back to
	 * build-metadata parsing — `pnpm@10.20.0+deadbeef`, whose tail is valid
	 * semver build metadata but not a corepack `<algo>.<hex>` hash, is
	 * intentionally not pinnable. Prerelease versions are accepted; ranges
	 * (`^9.0.0`), partial versions (`9`, `9.1`), dist-tags (`latest`,
	 * `berry`), leading zeros (`pnpm@012.0.0`) and padded versions
	 * (`pnpm@ 11.17.0`) fail with `reason: "version"`: the version substring is
	 * ruled on by {@link PackageManagerPin.VersionString}.
	 *
	 * @remarks
	 * {@link PackageManagerPin.parse} is defined in terms of this function; the
	 * two never diverge. Reach for the `Effect` variant inside Effect code — it
	 * carries the `PackageManagerPin.parse` tracing span — and for this one at
	 * synchronous boundaries.
	 *
	 * @param input - the pin string to parse
	 * @returns a `Result` succeeding with the parsed {@link PackageManagerPin},
	 * or failing with {@link InvalidPackageManagerPinError} when `input` is not
	 * a valid pin.
	 */
	static parseResult(input: string): Result.Result<PackageManagerPin, InvalidPackageManagerPinError> {
		const at = input.indexOf("@");
		if (at === -1) {
			return Result.fail(new InvalidPackageManagerPinError({ input, reason: "format" }));
		}
		const name = input.slice(0, at);
		if (!isPinName(name)) {
			return Result.fail(new InvalidPackageManagerPinError({ input, reason: "name" }));
		}
		const rest = input.slice(at + 1);
		// The first `+` begins the integrity component, unconditionally — the
		// version part of a pin never carries build metadata.
		const plus = rest.indexOf("+");
		const candidate = plus === -1 ? rest : rest.slice(0, plus);
		// The string-level ruling is the exported `VersionString` schema — the
		// same schema `@effected/package-json`'s field model consumes — and it is
		// stricter than the trimming parse: a padded version substring
		// (`pnpm@ 11.17.0`) fails typed here rather than being silently
		// canonicalized.
		if (!isPinVersion(candidate)) {
			return Result.fail(new InvalidPackageManagerPinError({ input, reason: "version" }));
		}
		const version = SemVer.parseResult(candidate);
		if (Result.isFailure(version)) {
			return Result.fail(new InvalidPackageManagerPinError({ input, reason: "version" }));
		}
		if (plus === -1) {
			return Result.succeed(PackageManagerPin.make({ name, version: version.success }));
		}
		const integrity = Schema.decodeUnknownExit(CorepackIntegrityHash)(rest.slice(plus + 1));
		if (Exit.isFailure(integrity)) {
			return Result.fail(new InvalidPackageManagerPinError({ input, reason: "integrity" }));
		}
		return Result.succeed(PackageManagerPin.make({ name, version: version.success, integrity: integrity.value }));
	}

	/**
	 * Parse a corepack pin string. Defined in terms of
	 * {@link PackageManagerPin.parseResult} — synchronous callers can use that
	 * variant directly.
	 *
	 * @param input - the pin string to parse
	 * @returns the parsed {@link PackageManagerPin}. Fails with
	 * {@link InvalidPackageManagerPinError} when `input` is not a valid pin.
	 */
	static readonly parse = Effect.fn("effected.npm.PackageManagerPin.parse")(
		(input: string) => Effect.fromResult(PackageManagerPin.parseResult(input)),
		SpanSeal.seal,
	);

	/**
	 * The environment that keeps an installed package manager in charge of a
	 * project that pins another version: set on the manager's process, the
	 * manager either runs itself or refuses, and never switches to the pinned
	 * version.
	 *
	 * @remarks
	 * Per manager:
	 *
	 * - **pnpm** — `pnpm_config_pm_on_fail=error` and
	 *   `PNPM_CONFIG_PM_ON_FAIL=error`. pnpm reads a project's
	 *   `packageManager` or `devEngines.packageManager` pin and, under
	 *   `pmOnFail: download`, downloads and runs the pinned version. With these
	 *   set, a project pinning another version fails with
	 *   `ERR_PNPM_BAD_PM_VERSION` instead. pnpm reads both spellings, the
	 *   uppercase one first, and an environment variable is applied after
	 *   `pnpm-workspace.yaml`, so a project's own configuration does not
	 *   override it. Both are set so a lowercase value elsewhere in the
	 *   environment cannot win either way.
	 * - **npm** — empty. npm checks `devEngines.packageManager` and, on a
	 *   mismatch, warns or fails with `EBADDEVENGINES` (`onFail: "download"`
	 *   fails too), and it ignores the `packageManager` field: it never runs
	 *   another npm.
	 * - **bun** — empty. bun neither switches to nor checks a version pinned in
	 *   `packageManager` or `devEngines.packageManager`.
	 *
	 * Pure: the answer is a fresh record the caller merges into the
	 * environment of the process it spawns.
	 *
	 * @example
	 * ```ts
	 * import { PackageManagerPin } from "@effected/npm";
	 *
	 * PackageManagerPin.keepInstalledEnvironment("pnpm");
	 * // => { pnpm_config_pm_on_fail: "error", PNPM_CONFIG_PM_ON_FAIL: "error" }
	 * ```
	 *
	 * @param name - the package manager that will run
	 * @returns the variables to set, empty for a manager that never switches
	 */
	static keepInstalledEnvironment(name: PackageManagerPinName): Readonly<Record<string, string>> {
		return name === "pnpm" ? { pnpm_config_pm_on_fail: "error", PNPM_CONFIG_PM_ON_FAIL: "error" } : {};
	}

	/**
	 * The arguments that install a project's dependencies with a package
	 * manager, frozen to its lockfile or free to update it, with or without
	 * lifecycle scripts. The manager's own executable is not among them: put
	 * the binary you mean to run in front.
	 *
	 * @remarks
	 * | Manager | `frozen` | `update` |
	 * | --- | --- | --- |
	 * | npm | `ci` | `install` |
	 * | pnpm | `install --frozen-lockfile` | `install --no-frozen-lockfile` |
	 * | bun | `install --frozen-lockfile` | `install` |
	 *
	 * `ignoreScripts: true` appends `--ignore-scripts`, which all three
	 * accept on these commands and which skips the project's own lifecycle
	 * scripts and its dependencies'. Without it nothing about scripts is
	 * passed, so the project's own setting stands (pnpm's `ignoreScripts`, an
	 * `.npmrc`'s `ignore-scripts`, bun's trusted dependencies).
	 *
	 * `frozen` fails rather than write the lockfile when it is out of date
	 * with the manifests. npm's `ci` also removes `node_modules` first and
	 * needs a lockfile to exist. pnpm's `update` row spells
	 * `--no-frozen-lockfile` because pnpm turns frozen mode on by itself when
	 * it detects CI; npm and bun do not, so a bare `install` updates.
	 *
	 * Pure: a fresh array each call.
	 *
	 * @example
	 * ```ts
	 * import { PackageManagerPin } from "@effected/npm";
	 *
	 * PackageManagerPin.installArguments("pnpm", { mode: "frozen", ignoreScripts: true });
	 * // => ["install", "--frozen-lockfile", "--ignore-scripts"]
	 * ```
	 *
	 * @param name - the package manager that will run
	 * @param options - frozen or update, and whether to skip lifecycle scripts
	 * @returns the arguments, the subcommand first
	 */
	static installArguments(
		name: PackageManagerPinName,
		options: PackageManagerInstallArgumentsOptions,
	): readonly [string, ...Array<string>] {
		const frozen = options.mode === "frozen";
		const base: [string, ...Array<string>] =
			name === "npm"
				? [frozen ? "ci" : "install"]
				: name === "pnpm"
					? ["install", frozen ? "--frozen-lockfile" : "--no-frozen-lockfile"]
					: frozen
						? ["install", "--frozen-lockfile"]
						: ["install"];
		return options.ignoreScripts === true ? [...base, "--ignore-scripts"] : base;
	}

	/**
	 * The pin without its integrity: `<name>@<version>`
	 * (`pnpm@12.6.0+sha512.<hex>` → `pnpm@12.6.0`), the bare form pnpm itself
	 * writes to the `packageManager` field.
	 */
	get bare(): string {
		return `${this.name}@${this.version.toString()}`;
	}

	/**
	 * The canonical pin string: `<name>@<version>` or
	 * `<name>@<version>+<integrity>`. The encode direction of
	 * {@link PackageManagerPin.FromString} prints exactly this.
	 */
	override toString(): string {
		return this.integrity === undefined ? this.bare : `${this.bare}+${this.integrity}`;
	}
}
