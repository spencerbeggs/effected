import { HttpRedaction } from "@effected/crypto";
import type { IntegrityHashBrand } from "@effected/npm";
import { CorepackIntegrityHash, DEFAULT_REGISTRY, PackageManagerPin, PackageManagerPinName } from "@effected/npm";
import type { PlatformError } from "effect";
import { Context, Effect, FileSystem, Layer, Option, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { ChildEnv } from "./ChildEnv.js";
import { FORCE_KILL_AFTER } from "./internal/archiveCommands.js";
import { digestFileHex } from "./internal/digest.js";
import { typeAt } from "./internal/fsProbe.js";
import { PNPM_EXE_PREFIX, detectMusl, isNodeScript, pnpmExeTarget, strongestSri } from "./internal/pnpmExe.js";
import { isWindowsRunner, runnerArch } from "./internal/runner.js";
import { cmdShim, gitBashShim, posixShim } from "./internal/shim.js";
import { quotedSubject, safeLine, token } from "./internal/showLine.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import { unveiled, veil } from "./internal/veil.js";
import { verified } from "./internal/verified.js";
import type { ToolInstallerError } from "./ToolInstaller.js";
import { ToolInstaller, toolInstallerStandIn } from "./ToolInstaller.js";

/**
 * The two `package.json` members the installer reads, as JSON text decoded to
 * an object. Both stay `unknown`: they are attacker-supplied, and their own
 * normalizers decide what survives.
 */
const decodeManifest = Schema.decodeUnknownEffect(
	Schema.fromJsonString(
		Schema.Struct({
			bin: Schema.optionalKey(Schema.Unknown),
			optionalDependencies: Schema.optionalKey(Schema.Unknown),
		}),
	),
);

/** A packument's `dist.integrity`, left `unknown` for `expectedFromSri` to judge. */
const decodePackument = Schema.decodeUnknownEffect(
	Schema.fromJsonString(
		Schema.Struct({
			dist: Schema.optionalKey(Schema.Struct({ integrity: Schema.optionalKey(Schema.Unknown) })),
		}),
	),
);

/**
 * The file in a cached entry that records what its install verified. A dot
 * name at the entry's root, beside the shim directory: no registry package or
 * bun zip ships one, and every install this module performs removes whatever
 * the artifact put at this path before it writes its own (or none), so the
 * file in an entry this installer wrote only ever says what this installer
 * checked.
 */
const INTEGRITY_RECORD = ".effected-integrity.json";

/**
 * The integrity record's contents: each digest an install verified, in
 * corepack `<algo>.<hex>` form. `package` is the manager's own artifact,
 * present only when the install was given an integrity for it; `native` is
 * pnpm's native binary, present on every pnpm install (it is always checked).
 */
const IntegrityRecord = Schema.Struct({
	package: Schema.optionalKey(Schema.String),
	native: Schema.optionalKey(Schema.String),
});
type IntegrityRecord = typeof IntegrityRecord.Type;
const decodeIntegrityRecord = Schema.decodeUnknownEffect(Schema.fromJsonString(IntegrityRecord));
const encodeIntegrityRecord = Schema.encodeEffect(Schema.fromJsonString(IntegrityRecord));

/** The fields every {@link (PackageManagerInstallerError:type)} member carries. */
const errorFields = {
	/** The package manager being installed. */
	name: PackageManagerPinName,
	/** The exact version being installed, in string form. */
	version: Schema.String,
	/**
	 * What was being worked on — a url, a path, or an OS/arch pair.
	 *
	 * @remarks
	 * Never a temporary path. A download, integrity or `extractFailed` failure
	 * names the address the artifact was fetched from, with its userinfo and
	 * credential query values redacted; a `cacheFailed` while writing into the
	 * staged entry names the file at the path it was to have in the tool cache.
	 */
	subject: Schema.optionalKey(Schema.String),
	/** The integrity expected (`<algo>.<hex>`), on a mismatch. */
	expected: Schema.optionalKey(Schema.String),
	/** The integrity the artifact actually hashed to, on a measured mismatch. */
	actual: Schema.optionalKey(Schema.String),
	/** The underlying failure, preserved structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
};

/**
 * A package manager install error about an integrity: `reason` is
 * `integrityMismatch`, `integrityUnverifiable` or `integrityMissing`, and
 * `artifact` is always set.
 *
 * @remarks
 * Its `_tag` is `PackageManagerInstallerError`, shared with
 * {@link PackageManagerInstallFailedError}, so
 * `Effect.catchTag("PackageManagerInstallerError", …)` catches both and a
 * `switch` on `reason` tells them apart. Build one with this class, or through
 * the {@link (PackageManagerInstallerError:variable)} constructor.
 *
 * @public
 */
export class PackageManagerIntegrityError extends Schema.TaggedError<PackageManagerIntegrityError>(
	"PackageManagerIntegrityError",
)("PackageManagerInstallerError", {
	/**
	 * `integrityMismatch` — a digest was computed and differs from what the pin
	 * or the `integrity` option (or, for pnpm's native binary, the registry or
	 * the caller's `nativeIntegrity`) declares, carrying both in `expected` and
	 * `actual`; nothing was cached. Also raised before anything runs, with
	 * `expected` and no `actual`, when the `integrity` option disagrees with
	 * the pin's. `integrityUnverifiable` — a digest the install needed could
	 * not be settled or computed: the `integrity` option is not a corepack
	 * `<algo>.<hex>` hash, a `nativeIntegrity` entry or the registry's
	 * packument lists no usable SRI, the packument could not be read, or the
	 * downloaded file could not be read back to hash it. It carries no
	 * `expected` or `actual`. `integrityMissing` — neither the pin nor the
	 * `integrity` option carries integrity and the caller asked for
	 * `requireIntegrity`, or — with `subject` naming the package — the caller
	 * supplied `nativeIntegrity` without an entry for the host's
	 * `@pnpm/exe.*` package.
	 *
	 * A failure about a downloaded artifact's bytes (a measured mismatch, or a
	 * download that could not be read back) names the address the artifact was
	 * fetched from in `subject`, with its userinfo and credential query values
	 * redacted, for both artifacts alike; never the temporary file it was
	 * saved to.
	 */
	reason: Schema.Literals(["integrityMismatch", "integrityUnverifiable", "integrityMissing"]),
	/**
	 * Which artifact the failure is about: `package` is the manager's own
	 * artifact (the registry tarball, or bun's zip), the one a pin's integrity
	 * or the `integrity` option names; `native` is pnpm's `@pnpm/exe.*` native
	 * binary, checked against `nativeIntegrity` or the registry's own record.
	 */
	artifact: Schema.Literals(["package", "native"]),
	...errorFields,
}) {
	override get message(): string {
		const pin = `${this.name}@${this.version}`;
		const what = this.artifact === "native" ? `the native binary of ${pin}` : pin;
		switch (this.reason) {
			case "integrityMismatch":
				return this.actual === undefined
					? `Integrity mismatch for ${what}${this.subject === undefined ? "" : `: ${this.subject}`}`
					: `Integrity mismatch for ${what}: expected ${this.expected}, got ${this.actual}`;
			case "integrityUnverifiable":
				return `Could not verify the integrity of ${what}${this.subject === undefined ? "" : ` (${this.subject})`}`;
			default:
				return this.subject === undefined
					? `Neither the pin for ${pin} nor the integrity option carries an integrity hash, and requireIntegrity is set`
					: `No integrity was supplied for ${this.subject}, which ${pin} needs on this runner`;
		}
	}
}

/**
 * A package manager install error for every reason that is not
 * about an integrity: the install failed, and no `artifact` is named.
 *
 * @remarks
 * Its `_tag` is `PackageManagerInstallerError`, shared with
 * {@link PackageManagerIntegrityError}. Its `artifact` is always `undefined`.
 *
 * @public
 */
export class PackageManagerInstallFailedError extends Schema.TaggedError<PackageManagerInstallFailedError>(
	"PackageManagerInstallFailedError",
)("PackageManagerInstallerError", {
	/**
	 * `downloadFailed`, `extractFailed` and `cacheFailed` mirror the
	 * {@link ToolInstallerError} that caused them, preserved on `cause`
	 * (`cacheFailed` also covers a shim or the integrity record that could not
	 * be written into the entry). `unsupportedPlatform` — no build exists for
	 * this runner's OS/architecture pair: bun publishes none, or pnpm ships no
	 * `@pnpm/exe.*` native binary for it. `layoutUnexpected` — the artifact
	 * extracted, but its contents are not shaped like the package manager it
	 * claims to be. The integrity reasons are
	 * {@link PackageManagerIntegrityError}.
	 */
	reason: Schema.Literals([
		"downloadFailed",
		"extractFailed",
		"unsupportedPlatform",
		"layoutUnexpected",
		"cacheFailed",
	]),
	...errorFields,
}) {
	/**
	 * Never set: only {@link PackageManagerIntegrityError} names an artifact.
	 * Declared so that `error.artifact` reads, as
	 * `"package" | "native" | undefined`, on a
	 * {@link (PackageManagerInstallerError:type)} not yet narrowed by `reason`.
	 */
	declare readonly artifact?: undefined;

	override get message(): string {
		const pin = `${this.name}@${this.version}`;
		switch (this.reason) {
			case "downloadFailed":
				return `Could not download ${pin}${this.subject === undefined ? "" : ` from ${this.subject}`}`;
			case "extractFailed":
				return `Could not extract ${pin}${this.subject === undefined ? "" : ` (${this.subject})`}`;
			case "unsupportedPlatform":
				return `No ${pin} build is published for ${this.subject}`;
			case "layoutUnexpected":
				return `The ${pin} artifact does not have the expected layout${this.subject === undefined ? "" : `: ${this.subject}`}`;
			default:
				return `Could not cache ${pin} into the tool cache${this.subject === undefined ? "" : `: ${this.subject}`}`;
		}
	}
}

/**
 * Raised when a package manager cannot be provisioned on the runner: a union
 * on `reason`, whose three integrity reasons always name the `artifact`.
 *
 * @remarks
 * Both members share the `_tag` `PackageManagerInstallerError`. A `switch`
 * over `reason` with no `default` is exhaustive, and its integrity arms read
 * `artifact` as `"package" | "native"`; a reason added upstream then fails to
 * compile there instead of falling through.
 *
 * @public
 */
export type PackageManagerInstallerError = PackageManagerIntegrityError | PackageManagerInstallFailedError;

/**
 * The value side of the `PackageManagerInstallerError` union: a constructor
 * that builds the member its `reason` names, and an `instanceof` test for
 * either member.
 *
 * @public
 */
export interface PackageManagerInstallerErrorConstructor {
	/** Build a {@link PackageManagerIntegrityError}: the integrity reasons require `artifact`. */
	new (props: ConstructorParameters<typeof PackageManagerIntegrityError>[0]): PackageManagerIntegrityError;
	/** Build a {@link PackageManagerInstallFailedError}, for every other reason. */
	new (props: ConstructorParameters<typeof PackageManagerInstallFailedError>[0]): PackageManagerInstallFailedError;
	/**
	 * Build the member the props' `reason` names, for props already typed as
	 * either member's (a spread of fields whose `reason` is not one literal).
	 */
	new (
		props:
			| ConstructorParameters<typeof PackageManagerIntegrityError>[0]
			| ConstructorParameters<typeof PackageManagerInstallFailedError>[0],
	): PackageManagerInstallerError;
	/** True for an instance of either member. */
	[Symbol.hasInstance](value: unknown): value is PackageManagerInstallerError;
	/**
	 * The schema of the union: both members, told apart by `reason`.
	 *
	 * @remarks
	 * For a consumer that carries the error inside a schema of its own, so it
	 * does not restate the members. Decoding rejects an integrity reason with no
	 * `artifact`.
	 */
	readonly schema: Schema.Union<
		readonly [typeof PackageManagerIntegrityError, typeof PackageManagerInstallFailedError]
	>;
}

/**
 * The failure `PackageManagerInstaller.install`'s span ends with in place of `error`: the same member with its
 * `cause` passed through {@link toolInstallerStandIn}, for one whose cause is a {@link ToolInstallerError} carrying
 * what an extraction tool printed; a bare {@link ToolInstallerError} (elected to a defect) through it too; any other
 * value as it is.
 */
const packageManagerStandIn = (error: unknown): unknown => {
	if (!(error instanceof PackageManagerIntegrityError || error instanceof PackageManagerInstallFailedError)) {
		return toolInstallerStandIn(error);
	}
	const cause = toolInstallerStandIn(error.cause);
	if (cause === error.cause) {
		return error;
	}
	const fields = {
		name: error.name,
		version: error.version,
		...(error.subject === undefined ? {} : { subject: error.subject }),
		...(error.expected === undefined ? {} : { expected: error.expected }),
		...(error.actual === undefined ? {} : { actual: error.actual }),
		cause,
	};
	return error instanceof PackageManagerIntegrityError
		? new PackageManagerIntegrityError({ reason: error.reason, artifact: error.artifact, ...fields })
		: new PackageManagerInstallFailedError({ reason: error.reason, ...fields });
};

type IntegrityProps = ConstructorParameters<typeof PackageManagerIntegrityError>[0];
type FailedProps = ConstructorParameters<typeof PackageManagerInstallFailedError>[0];

/** Whether the props name an integrity reason, so {@link PackageManagerIntegrityError} is the member to build. */
const isIntegrityProps = (props: IntegrityProps | FailedProps): props is IntegrityProps =>
	props.reason === "integrityMismatch" ||
	props.reason === "integrityUnverifiable" ||
	props.reason === "integrityMissing";

/**
 * Raised when a package manager cannot be provisioned on the runner. Called
 * with `new`, it builds the member its `reason` names, and `instanceof` holds
 * for both members. See {@link PackageManagerInstallerErrorConstructor}.
 *
 * @public
 */
// A function called with `new` that returns an object yields that object, which is how one constructor builds either
// class. TypeScript cannot type a plain function as having construct signatures, hence the one cast below.
export const PackageManagerInstallerError: PackageManagerInstallerErrorConstructor = Object.defineProperties(
	function PackageManagerInstallerError(props: IntegrityProps | FailedProps): PackageManagerInstallerError {
		return isIntegrityProps(props)
			? new PackageManagerIntegrityError(props)
			: new PackageManagerInstallFailedError(props);
	},
	{
		[Symbol.hasInstance]: {
			value: (value: unknown): boolean =>
				value instanceof PackageManagerIntegrityError || value instanceof PackageManagerInstallFailedError,
		},
		schema: {
			value: Schema.Union([PackageManagerIntegrityError, PackageManagerInstallFailedError]),
			enumerable: true,
		},
	},
) as unknown as PackageManagerInstallerErrorConstructor;

/**
 * How {@link PackageManagerInstallerShape.install} should behave.
 *
 * @public
 */
export interface PackageManagerInstallOptions<E = never, R = never> {
	/**
	 * Fail with `integrityMissing` when neither the pin nor the `integrity`
	 * option carries an integrity hash, instead of installing the artifact
	 * unverified. Off by default, because a pin with no integrity is the
	 * ordinary case: pnpm writes none by default, and in-the-wild `devEngines`
	 * pins routinely carry none. Without it, an unverified install is logged
	 * at debug and answered with `verified: false`, which is how a caller
	 * learns the artifact was not checked.
	 */
	readonly requireIntegrity?: boolean | undefined;
	/**
	 * The expected integrity of the manager's own artifact, supplied beside
	 * the pin rather than through its `+<integrity>` tail — for a caller whose
	 * digest comes from somewhere other than the pin (a lockfile, or the
	 * registry's `dist.integrity`) and that should not have to rewrite the pin
	 * to carry it.
	 *
	 * @remarks
	 * Corepack form only (`<algo>.<hex>`), the same brand the pin's own
	 * `integrity` carries; convert a registry or lockfile SRI string with
	 * `CorepackIntegrityHash.fromSri` from `@effected/npm`. It verifies
	 * exactly what a pin integrity verifies — the registry tarball for npm
	 * and pnpm, the platform zip for bun — and stands in for the pin's in
	 * every rule: the download is verified and answered with `verified: true`,
	 * it satisfies `requireIntegrity`, an npm pin is never answered by the
	 * runner's ambient npm, and a tool-cache hit is matched against the
	 * entry's integrity record exactly as it is for an integrity-carrying pin.
	 *
	 * Fail-closed, before any cache lookup or download: a value not in corepack
	 * form (an SRI hash) fails with `integrityUnverifiable`
	 * (`artifact: "package"`, `subject` naming the option); and when the pin also carries
	 * an integrity and the two differ, the install fails with
	 * `integrityMismatch` (`expected` is this option, no `actual`, `subject`
	 * names the pin's value) — neither is chosen silently. Equal values verify
	 * once. It governs the wrapper only; pnpm's native binary is
	 * `nativeIntegrity`'s business.
	 */
	readonly integrity?: IntegrityHashBrand | undefined;
	/**
	 * The npm registry host the npm and pnpm tarballs download from.
	 * Defaults to `https://registry.npmjs.org`. A corporate mirror qualifies
	 * when it serves the standard `/<name>/-/<basename>-<version>.tgz` tarball
	 * route and — for pnpm, whose native binary is a second
	 * artifact verified against the registry's own integrity — the
	 * `/<name>/<version>` packument route as JSON carrying `dist.integrity`.
	 * A tarball-only proxy fails a pnpm pin with `downloadFailed` naming
	 * that packument url — unless `nativeIntegrity` vouches for the host's
	 * native package, which skips the packument. bun does not ship through a
	 * registry — its per-platform zip always comes from GitHub releases.
	 */
	readonly registry?: string | undefined;
	/**
	 * The expected Subresource Integrity of each pnpm native-binary package,
	 * keyed by bare package name with no version (`"@pnpm/exe.linux-x64"`) —
	 * usually read straight from the lockfile, which records every platform's
	 * entry.
	 *
	 * @remarks
	 * Consulted only for a pin whose wrapper overlays a native binary (pnpm);
	 * every other pin ignores it. When supplied, the installer verifies the
	 * host's `@pnpm/exe.<target>` tarball against this map's entry (its
	 * strongest listed algorithm) INSTEAD of the registry's packument, so the
	 * packument route is never requested and a tarball-only mirror suffices.
	 * Fail-closed throughout: a map with no entry for the host's package fails
	 * with `integrityMissing` naming that package, an entry carrying no
	 * parseable SRI fails with `integrityUnverifiable`, and a tarball that
	 * hashes to anything else fails with `integrityMismatch` naming the
	 * tarball url, each with `artifact: "native"`. Absent, the registry's own
	 * `dist.integrity` is the authority.
	 *
	 * A tool-cache hit is checked against it too: the host's entry must equal
	 * the native digest the entry's integrity record holds, in the same
	 * algorithm, or the hit is reinstalled over. The map's own failures
	 * (`integrityMissing`, `integrityUnverifiable`) fail a hit as they fail an
	 * install.
	 */
	readonly nativeIntegrity?: Readonly<Record<string, string>> | undefined;
	/**
	 * Whether an npm pin may be answered by the runner's own ambient npm.
	 * Defaults to `true`.
	 *
	 * @remarks
	 * Set `false` when the run REPLACES node: a consumer that installs a pinned
	 * node in the same run puts that node's bundled npm ahead of the runner's on
	 * every path that matters afterward (the install child's `PATH`, and every
	 * later workflow step via `GITHUB_PATH`). The ambient probe interrogates the
	 * RUNNER's npm, so its exact-version match can diverge from the npm that
	 * actually executes once the pinned node shadows it. Suppressing the probe
	 * skips it entirely — no `npm --version` is ever spawned — and the install
	 * goes straight to the tool-cache/dist path, answering
	 * `source: "tool-cache"` with its own `binDir` as usual.
	 *
	 * The probe's child gets the action's environment without the action's
	 * and the step's private variables (`ChildEnv.actionAndStepPrivate`: the
	 * inputs, the saved state, the runtime tokens and the runner's command
	 * files).
	 *
	 * An integrity turns the ambient answer off whatever this option says: a
	 * pin carrying one (its `+<integrity>` tail or the `integrity` option) is
	 * never answered by the runner's own npm, because that npm is not an
	 * artifact this installer hashed. The probe is not spawned, and the pin is
	 * installed and verified like any other. An ambient answer is therefore
	 * always for a pin with no integrity, and always `verified: false`.
	 *
	 * A `verify` turns the ambient answer off too: the runner's own npm is not
	 * an entry this installer can evict and install again, so a call carrying
	 * one is always answered from the tool cache.
	 */
	readonly allowAmbient?: boolean | undefined;
	/**
	 * The caller's own check of the tool-cache entry the call is about to
	 * answer, such as running the manager for its version. It runs on a cache
	 * hit and on a fresh install, and `entry.hit` says which.
	 *
	 * @remarks
	 * - **A hit that fails it** is evicted, as `ToolInstaller.remove` evicts
	 *   an entry, and installed once more, and the fresh entry is checked
	 *   again. The answer then carries `replaced: true`, so the caller can say
	 *   that the cached entry failed its check and was replaced.
	 * - **A fresh install that fails it** fails the call with the error
	 *   `verify` failed with, typed: the call's error is
	 *   `PackageManagerInstallerError | E`, and `verify`'s requirements are the
	 *   call's. The entry it just installed is evicted first, best-effort, so
	 *   the next run does not find a manager that already failed. There is no
	 *   second install.
	 * - **No ambient answer.** A call carrying `verify` is never answered by
	 *   the runner's own npm, whatever `allowAmbient` says; see
	 *   {@link PackageManagerInstallOptions.allowAmbient}.
	 * - **A defect or an interruption** inside `verify` is not a failed check:
	 *   it ends the call as it is, and nothing is evicted.
	 *
	 * **The kit never logs, shows or records what `verify` failed with.** It
	 * runs outside this installer's spans, so its error is in no span's exit
	 * the kit records, and no log line or `show` names it. Only the caller,
	 * who gets the error, decides whether it is safe to print. The eviction
	 * and the second install are the installer's own work, recorded as the
	 * `ToolInstaller.remove` and `install` spans they are, and a failed
	 * eviction is a `cacheFailed` naming the entry.
	 */
	verify?(entry: PackageManagerEntry): Effect.Effect<void, E, R>;
}

/**
 * The tool-cache entry a {@link PackageManagerInstallerShape.install} call is
 * about to answer, as its `verify` sees it.
 *
 * @public
 */
export interface PackageManagerEntry {
	/** The answer the call is about to give. */
	readonly installed: CachedPackageManager;
	/**
	 * `true` when the entry was already in the tool cache, and `false` when
	 * this call installed it.
	 */
	readonly hit: boolean;
}

/**
 * A package manager the runner's own toolchain already had: nothing was
 * downloaded and nothing was cached, so there is no directory to publish.
 *
 * @remarks
 * `bins` values are bare command names (`npm`, `npx`) resolved through the
 * ambient `PATH` — the toolchain already put them there.
 *
 * @public
 */
export class AmbientPackageManager extends Schema.Class<AmbientPackageManager>("AmbientPackageManager")({
	/** The discriminant: the runner's own toolchain answered. */
	source: Schema.tag("ambient"),
	/** The package-manager name (`npm`, `pnpm` or `bun`). */
	name: PackageManagerPinName,
	/** The exact installed version, in string form. */
	version: Schema.String,
	/** Bin name → the ambient command name that invokes it. */
	bins: Schema.Record(Schema.String, Schema.String),
	/**
	 * Always `false`: the runner's own npm is not an artifact the installer
	 * hashed, and a pin carrying an integrity is never answered ambient.
	 * Filled by `make`, and a record without it decodes to `false`.
	 */
	verified: Schema.tag(false).pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
}) {}

/**
 * A package manager living in the runner's tool cache — found there, or
 * installed into it by this call.
 *
 * @remarks
 * `binDir` is the directory a consumer hands to `ActionOutputs.addPath` to
 * make the manager invokable by name in subsequent workflow steps. For the
 * npm-registry managers it is the entry's `.bin` directory of executable
 * shims this installer writes (`#!/bin/sh` exec wrappers; on Windows a
 * `.cmd` wrapper plus an extensionless Git Bash sibling per bin, because
 * Git Bash does not apply `PATHEXT` and never resolves the `.cmd` by the
 * bare name); for bun it is the entry directory itself, because the cached
 * `bun` binary is directly executable and a shim would add nothing but a
 * fork. `bins` still maps each published bin name to the underlying entry —
 * a Node script to run with `node` for npm; an
 * executable to run directly for bun and for pnpm, whose `pnpm` is the
 * host's native binary (overlaid onto the cached wrapper the way pnpm's own
 * install script does) and whose `pn`/`pnpx`/`pnx` are shell aliases of it.
 * Each shim already applies that distinction. Calling `addPath` remains
 * deliberately the consumer's move, and note that `addPath` targets
 * *subsequent* steps: a same-process probe must use the absolute paths in
 * `bins` or `binDir`.
 *
 * @public
 */
export class CachedPackageManager extends Schema.Class<CachedPackageManager>("CachedPackageManager")({
	/** The discriminant: the manager lives in the tool cache. */
	source: Schema.tag("tool-cache"),
	/** The package-manager name (`npm`, `pnpm` or `bun`). */
	name: PackageManagerPinName,
	/** The exact installed version, in string form. */
	version: Schema.String,
	/** The cached entry: `<tool-cache>/<name>/<version>/<arch>`. */
	directory: Schema.String,
	/** The directory to `addPath` — executable shims, or bun's own directory. */
	binDir: Schema.String,
	/** Bin name → the absolute path of the underlying entry point. */
	bins: Schema.Record(Schema.String, Schema.String),
	/**
	 * Whether this answer's artifact was checked against the integrity the
	 * caller supplied — the pin's `+<integrity>` tail or the `integrity`
	 * option.
	 *
	 * @remarks
	 * `true` when that integrity was given and matched: the downloaded
	 * artifact hashed to it, or, on a cache hit, the entry's integrity record
	 * holds it (a hit whose record does not is reinstalled over, so a `true`
	 * hit is one this installer verified when it wrote the entry). `false`
	 * when no integrity was supplied, whatever else was checked. pnpm's
	 * native binary does not move it: the binary is always checked on
	 * install, against `nativeIntegrity` when given and otherwise against the
	 * registry's own record, which is not a digest the caller supplied. The
	 * record is what this installer wrote, not a re-hash: anything that can
	 * write the tool cache can rewrite it. Defaults to `false` in `make`, and
	 * a record without it decodes to `false`.
	 */
	verified: Schema.Boolean.pipe(
		Schema.withConstructorDefault(Effect.succeed(false)),
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
	/**
	 * `true` when a cached entry failed the call's `verify` and this call
	 * evicted it and installed the manager again; `false` otherwise, and
	 * always without `verify`. Defaults to `false` in `make`, and a record
	 * without it decodes to `false`.
	 */
	replaced: Schema.Boolean.pipe(
		Schema.withConstructorDefault(Effect.succeed(false)),
		Schema.withDecodingDefaultKey(Effect.succeed(false)),
	),
}) {}

/**
 * An installed package manager, discriminated by `source`: `ambient` carries
 * no directory, `tool-cache` carries the cached `directory` and the
 * `addPath`-able `binDir`. The union is a `Schema`, so the record round-trips
 * through `ActionState` for a later phase to read back.
 *
 * @remarks
 * **Construct the variant classes, never the union.** The union's inherited
 * `make` typechecks against *both* variants at once, so a wrong field yields
 * a confusing two-branch error instead of "this variant wants X" — reach for
 * {@link AmbientPackageManager}`.make` / {@link CachedPackageManager}`.make`,
 * whose `Schema.tag` fills `source` for you. The same tag is why an
 * overrides-style test helper should be typed
 * `Partial<Omit<typeof CachedPackageManager.Type, "source">>` — a plain
 * `Partial` offers `source`, which `make` auto-fills and rejects as input.
 *
 * @public
 */
export const InstalledPackageManager = Schema.Union([AmbientPackageManager, CachedPackageManager]);

/**
 * The decoded type of {@link (InstalledPackageManager:variable)}:
 * {@link AmbientPackageManager} `|` {@link CachedPackageManager}.
 *
 * @public
 */
export type InstalledPackageManager = typeof InstalledPackageManager.Type;

/**
 * The members of the {@link PackageManagerInstaller} service: `install` the
 * exact package-manager version a pin names.
 *
 * @public
 */
export interface PackageManagerInstallerShape {
	/**
	 * Provision the exact package-manager version a pin names, answering with
	 * where it landed and how to invoke it.
	 *
	 * @remarks
	 * **What an integrity covers.** The pin's integrity (or the `integrity`
	 * option) covers the manager's own artifact: the registry tarball for npm
	 * and pnpm, the platform zip for bun. For pnpm that tarball is only the
	 * wrapper; its `pnpm` bin is a placeholder for a native binary shipped as a
	 * separate `@pnpm/exe.<os>-<arch>` package, which is checked against
	 * `nativeIntegrity` when given and otherwise against the registry's own
	 * `dist.integrity` for that package — fail-closed either way, but not
	 * against a digest the pin names.
	 *
	 * **A cache hit and the integrity.** An install that verified a digest
	 * records it in the entry, and a hit for a call that supplies an integrity
	 * (or, for pnpm, `nativeIntegrity`) is answered only when that record holds
	 * the same digest; otherwise the entry is reinstalled over through the
	 * same stage-and-swap as a fresh install. A call that supplies none is
	 * answered from any entry with a valid layout, as before.
	 * `CachedPackageManager.verified` says which of the two an answer is.
	 *
	 * **`verify`.** The caller's own check of the entry, a hit or a fresh
	 * install; a hit that fails it is replaced, and a fresh install that fails
	 * it fails the call with the caller's own error. See
	 * {@link PackageManagerInstallOptions.verify}.
	 */
	readonly install: <E = never, R = never>(
		pin: PackageManagerPin,
		options?: PackageManagerInstallOptions<E, R>,
	) => Effect.Effect<InstalledPackageManager, PackageManagerInstallerError | E, R>;
}

/**
 * One tool-cache entry seeded into a {@link PackageManagerInstaller.makeTest}
 * double.
 *
 * @remarks
 * {@link PackageManagerInstaller.makeTest} judges the entry over the seeded
 * `files` and writes nothing, so the `directory` and `binDir` it answers are
 * paths that do not exist on disk. For a test that runs what it was handed,
 * {@link PackageManagerInstaller.layerTestOnDisk} writes them under a root.
 *
 * @public
 */
export interface PackageManagerInstallerTestEntry {
	/** The package-manager name, as the pin names it. */
	readonly name: typeof PackageManagerPinName.Type;
	/** The exact version, as the pin names it. */
	readonly version: string;
	/**
	 * The files the entry holds: `/`-separated paths relative to it, each
	 * mapped to its contents (`"package.json"` to the manifest's JSON text).
	 * The installer's layout check reads them exactly as it reads a real entry,
	 * so an entry whose manifest names a bin it does not hold, or whose pnpm
	 * bin is still the placeholder, is not answered. Absent or empty is an
	 * entry that holds nothing.
	 */
	readonly files?: Readonly<Record<string, string>> | undefined;
	/**
	 * The digests the entry records as verified by the install that wrote
	 * it, in corepack `<algo>.<hex>` form: `package` for the manager's own
	 * artifact, `native` for pnpm's native binary. Absent is an entry with no
	 * record, which a call carrying an integrity reinstalls over.
	 */
	readonly verified?: { readonly package?: string | undefined; readonly native?: string | undefined } | undefined;
}

/**
 * {@link PackageManagerInstallerShape.install} as a double's plain override: the pin and the call's options without
 * `verify`, answered with the install. See {@link PackageManagerInstallerTestOverrides}.
 *
 * @public
 */
export type PackageManagerInstallerTestInstall = (
	pin: PackageManagerPin,
	options?: Omit<PackageManagerInstallOptions, "verify">,
) => Effect.Effect<InstalledPackageManager, PackageManagerInstallerError>;

/**
 * The member a {@link PackageManagerInstaller.makeTest} double takes as an
 * override: `install` as a plain function.
 *
 * @remarks
 * The service's `install` is generic in the error and requirements of
 * `verify`. A double's needs no type parameters: it is handed the pin and
 * the call's options without `verify` (typed so, and a function declared
 * over the whole `PackageManagerInstallOptions` is accepted too), and the
 * double runs the call's `verify` over its answer as over a fresh install
 * (`hit: false`).
 *
 * @example
 * Record each call and answer a fixed install:
 *
 * ```ts
 * import type { PackageManagerInstallOptions } from "@effected/github-actions";
 * import { CachedPackageManager, PackageManagerInstaller } from "@effected/github-actions";
 * import { Effect } from "effect";
 *
 * const calls: Array<PackageManagerInstallOptions | undefined> = [];
 * const layer = PackageManagerInstaller.layerTest({
 *   install: (pin, options) =>
 *     Effect.sync(() => {
 *       calls.push(options);
 *       return CachedPackageManager.make({
 *         name: pin.name,
 *         version: pin.version.toString(),
 *         directory: "/cache/pnpm",
 *         binDir: "/cache/pnpm/.bin",
 *         bins: { pnpm: "/cache/pnpm/.bin/pnpm" },
 *       });
 *     }),
 * });
 * ```
 *
 * @public
 */
export interface PackageManagerInstallerTestOverrides {
	/**
	 * {@link PackageManagerInstallerShape.install} as a plain function: a {@link PackageManagerInstallerTestInstall}; see
	 * {@link PackageManagerInstallerTestOverrides}.
	 */
	install?(
		pin: PackageManagerPin,
		options?: Omit<PackageManagerInstallOptions, "verify">,
	): Effect.Effect<InstalledPackageManager, PackageManagerInstallerError>;
}

/**
 * The seeded tool cache of a {@link PackageManagerInstaller.makeTest} double.
 *
 * @public
 */
export interface PackageManagerInstallerTestOptions {
	/**
	 * The entries the double's tool cache holds. Giving this, even empty,
	 * turns on the double's cache model; see
	 * {@link PackageManagerInstaller.makeTest}.
	 */
	readonly cached?: ReadonlyArray<PackageManagerInstallerTestEntry> | undefined;
	/**
	 * What an install leaves in the double's tool cache, per manager and
	 * version: the entry the install path installs, declared as a seeded
	 * entry is. Read only with the cache model on (`cached` given).
	 *
	 * @remarks
	 * A declared entry joins the model when the install path is taken,
	 * replacing the one it was installed over, with the integrity record the
	 * live install would write unless it declares its own `verified`, and
	 * {@link PackageManagerInstaller.layerTestOnDisk} writes its `files`. A
	 * manager and version with none here takes the `install` override, as
	 * before.
	 */
	readonly installs?: ReadonlyArray<PackageManagerInstallerTestEntry> | undefined;
	/**
	 * The runner's OS as `RUNNER_OS` spells it (`Linux`, `macOS`, `Windows`).
	 * Defaults to `Linux`. It decides the Windows layout (`bun.exe`, pnpm's
	 * `.exe` bins) and, with `arch`, the host's pnpm native package.
	 */
	readonly runnerOs?: string | undefined;
	/**
	 * The architecture in Node's spelling (`x64`, `arm64`), for the cache path
	 * and the host's pnpm native package. Defaults to the host's
	 * `process.arch`, as {@link ToolInstallerTestOptions.arch} does.
	 */
	readonly arch?: string | undefined;
	/** The tool-cache root; see {@link ToolInstallerTestOptions.root}. */
	readonly root?: string | undefined;
}

/** Where the npm-registry managers' artifacts come from, resolved once by `install`. */
interface RegistrySource {
	/** The registry host, trailing slashes stripped. */
	readonly registry: string;
	/** The caller's native-binary integrity map, when one was supplied. */
	readonly nativeIntegrity: Readonly<Record<string, string>> | undefined;
}

/** What a package directory's own manifest declares, normalized. */
interface PackageManifest {
	readonly bins: Record<string, string>;
	readonly nativePackages: Record<string, string>;
}

/** An expected digest, split into its algorithm and hex. */
interface ExpectedDigest {
	readonly algorithm: string;
	readonly hex: string;
}

/** The runner facts the installer decides by, resolved on first `install`. */
interface RunnerHost {
	/** `RUNNER_OS` as the runner spells it, or empty off a runner. */
	readonly runnerOs: string;
	/** The architecture in Node's spelling. */
	readonly arch: string;
	readonly windows: boolean;
	/** Whether the host libc is musl; only meaningful on linux. */
	readonly musl: boolean;
}

/**
 * The reads the cache-hit check makes of an entry. The live layer reads the
 * filesystem; the test double reads its seeded files. Both run the same
 * check over them.
 */
interface EntryView {
	readonly readText: (file: string) => Effect.Effect<string, unknown>;
	readonly typeAt: (file: string) => Effect.Effect<FileSystem.File.Type | undefined>;
	/** The first two bytes of a file, or `None` when it cannot be read. */
	readonly head: (file: string) => Effect.Effect<Option.Option<Uint8Array>>;
}

/** What the cache-hit check concluded about an entry it will answer. */
type JudgedEntry =
	| { readonly kind: "bun"; readonly binary: string }
	| { readonly kind: "registry"; readonly bins: Record<string, string> };

/** The shim directory name inside a cached npm-registry-manager entry. */
const SHIM_DIR = ".bin";

/** The bin names pnpm's wrapper publishes, every one of which becomes the native binary on Windows. */
const PNPM_NATIVE_BIN_NAMES: ReadonlyArray<string> = ["pnpm", "pn", "pnpx", "pnx"];

/**
 * The bun release asset name for a runner platform, or `None` when bun
 * publishes no build for it.
 *
 * Asset names verified against the `bun-v1.3.14` release: `bun-{linux,darwin,
 * windows}-{x64,aarch64}.zip`, with the runner's `RUNNER_OS` values mapped to
 * bun's spelling (`macOS` → `darwin`) and the Node arch spelling to bun's
 * (`arm64` → `aarch64`).
 */
const BUN_OS: Readonly<Record<string, string>> = { linux: "linux", macos: "darwin", windows: "windows" };
const BUN_CPU: Readonly<Record<string, string>> = { x64: "x64", arm64: "aarch64" };
const bunTarget = (runnerOs: string, arch: string): Option.Option<string> => {
	const os = BUN_OS[runnerOs.toLowerCase()];
	const cpu = BUN_CPU[arch];
	return os === undefined || cpu === undefined ? Option.none() : Option.some(`bun-${os}-${cpu}`);
};

const bunBinaryName = (host: RunnerHost): string => (host.windows ? "bun.exe" : "bun");

/** The registry tarball url for an npm-registry-distributed manager. */
const registryTarballUrl = (name: string, version: string, registry: string): string =>
	`${registry}/${name}/-/${name}-${version}.tgz`;

/** Normalize a package.json `bin` value into name → relative path entries. */
const normalizeBins = (bin: unknown, fallbackName: string): Option.Option<Record<string, string>> => {
	if (typeof bin === "string") {
		return Option.some({ [fallbackName]: bin.replace(/^\.\//, "") });
	}
	if (typeof bin !== "object" || bin === null) {
		return Option.none();
	}
	const entries: Record<string, string> = {};
	for (const [name, value] of Object.entries(bin)) {
		if (typeof value !== "string") {
			return Option.none();
		}
		entries[name] = value.replace(/^\.\//, "");
	}
	return Object.keys(entries).length === 0 ? Option.none() : Option.some(entries);
};

/**
 * The `@pnpm/exe.<target>` → version entries of an `optionalDependencies`
 * value, and nothing else: only well-formed string pairs under that prefix
 * survive, so a hostile or malformed map cannot smuggle a package name
 * into a registry url.
 */
const nativePackagesOf = (optionalDependencies: unknown): Record<string, string> => {
	if (typeof optionalDependencies !== "object" || optionalDependencies === null) {
		return {};
	}
	const entries: Record<string, string> = {};
	for (const [name, version] of Object.entries(optionalDependencies)) {
		if (name.startsWith(PNPM_EXE_PREFIX) && typeof version === "string") {
			entries[name] = version;
		}
	}
	return entries;
};

/**
 * pnpm's Windows overlay places the native binary as `<name>.exe` for every
 * wrapper bin and repoints `bin` at those; this is that repoint, applied to
 * the in-memory map (the shims and the record) rather than the manifest.
 */
const nativeWindowsBins = (bins: Record<string, string>): Record<string, string> =>
	Object.fromEntries(
		Object.entries(bins).map(([name, relative]) =>
			PNPM_NATIVE_BIN_NAMES.includes(name) ? [name, `${relative}.exe`] : [name, relative],
		),
	);

const errorFor =
	(pin: PackageManagerPin) =>
	(
		fields: Omit<IntegrityProps, "name" | "version"> | Omit<FailedProps, "name" | "version">,
	): PackageManagerInstallerError =>
		new PackageManagerInstallerError({ name: pin.name, version: pin.version.toString(), ...fields });

const assertFile = (
	view: EntryView,
	pin: PackageManagerPin,
	file: string,
	subject: string,
): Effect.Effect<void, PackageManagerInstallerError> =>
	Effect.gen(function* () {
		if ((yield* view.typeAt(file)) !== "File") {
			return yield* Effect.fail(errorFor(pin)({ reason: "layoutUnexpected", subject }));
		}
	});

/**
 * What a package directory's own manifest says about its entry points: the
 * `bin` map, plus the `@pnpm/exe.*` optional dependencies that mark the
 * pnpm native-binary layout (empty for every other manager). A pnpm
 * artifact without one is refused as `layoutUnexpected`.
 *
 * Read from the artifact rather than hardcoded per manager: the `pnpm` bin
 * is a placeholder for a native binary shipped as a separate package. Both
 * maps are attacker-supplied bytes and are normalized to string → string
 * before anything downstream reads them.
 */
const readPackageManifest = (
	view: EntryView,
	path: Path.Path,
	pin: PackageManagerPin,
	packageDir: string,
): Effect.Effect<PackageManifest, PackageManagerInstallerError> =>
	Effect.gen(function* () {
		const manifestPath = path.join(packageDir, "package.json");
		const raw = yield* view
			.readText(manifestPath)
			.pipe(
				Effect.mapError((cause) => errorFor(pin)({ reason: "layoutUnexpected", subject: "no package.json", cause })),
			);
		// Not JSON, or JSON that is not an object (`null` included), is one
		// failure: there is no manifest to read a bin from.
		const manifest = yield* decodeManifest(raw).pipe(
			Effect.mapError((cause) =>
				errorFor(pin)({ reason: "layoutUnexpected", subject: "unparseable package.json", cause }),
			),
		);
		const bins = Option.getOrUndefined(normalizeBins(manifest.bin, pin.name));
		if (bins === undefined) {
			return yield* Effect.fail(errorFor(pin)({ reason: "layoutUnexpected", subject: "package.json names no bin" }));
		}
		for (const [name, relative] of Object.entries(bins)) {
			const target = path.join(packageDir, relative);
			// The manifest is attacker-supplied bytes: a bin of "../../payload.js"
			// resolves OUTSIDE the package directory, and everything downstream —
			// the existence check, the shim target, the published `bins` paths —
			// would then chmod and execute a file the tarball never legitimately
			// owned. Containment is checked on the resolved path, so `..` smuggled
			// through any spelling is caught.
			const containment = path.relative(packageDir, target);
			if (containment === ".." || containment.startsWith(`..${path.sep}`) || path.isAbsolute(containment)) {
				return yield* Effect.fail(
					errorFor(pin)({
						reason: "layoutUnexpected",
						subject: `bin ${name} (${relative}) escapes the package directory`,
					}),
				);
			}
			yield* assertFile(view, pin, target, `bin ${name} (${relative}) is missing`);
		}
		const nativePackages = nativePackagesOf(manifest.optionalDependencies);
		// pnpm 12 is the only provisionable pnpm: its layout is the one whose
		// wrapper declares a native binary. Anything else is refused, never
		// shimmed as a Node entry point.
		if (pin.name === "pnpm" && Object.keys(nativePackages).length === 0) {
			return yield* Effect.fail(
				errorFor(pin)({
					reason: "layoutUnexpected",
					subject: `package.json declares no ${PNPM_EXE_PREFIX}* optionalDependency`,
				}),
			);
		}
		return { bins, nativePackages };
	});

/**
 * Whether a file is still pnpm's shebang-less placeholder (a `#`-led text
 * file that is not a `#!` script) rather than the native binary meant to
 * overlay it — the mark of an entry written without the overlay, by an
 * older writer or a foreign one that ran no lifecycle scripts. Anything else
 * (a shebang, an executable's magic, an unreadable or empty file) is left to
 * the ordinary layout checks.
 */
const isPlaceholder = (view: EntryView, file: string): Effect.Effect<boolean> =>
	Effect.map(view.head(file), (head) =>
		Option.match(head, {
			onNone: () => false,
			onSome: (bytes) => bytes.length >= 1 && bytes[0] === 0x23 && bytes[1] !== 0x21,
		}),
	);

/**
 * The strongest digest an SRI value lists — or, when it is not a string or
 * lists no usable algorithm, `integrityUnverifiable` naming `subject`.
 */
const expectedFromSri = (
	pin: PackageManagerPin,
	sri: unknown,
	subject: string,
): Effect.Effect<ExpectedDigest, PackageManagerInstallerError> =>
	Option.match(typeof sri === "string" ? strongestSri(sri) : Option.none(), {
		onNone: () => Effect.fail(errorFor(pin)({ reason: "integrityUnverifiable", artifact: "native", subject })),
		onSome: Effect.succeed,
	});

/**
 * The expected integrity of a native package as the caller's
 * `nativeIntegrity` map records it — fail-closed: no entry for the host's
 * package is `integrityMissing` (a lockfile records every platform, so a
 * gap means the map is inconsistent), and an entry with no usable SRI is
 * `integrityUnverifiable`, both naming the package.
 */
const suppliedIntegrity = (
	pin: PackageManagerPin,
	packageName: string,
	nativeIntegrity: Readonly<Record<string, string>>,
): Effect.Effect<ExpectedDigest, PackageManagerInstallerError> => {
	// An own-property read: the map is caller data, and an inherited
	// member must never stand in for a recorded checksum.
	const supplied = Object.hasOwn(nativeIntegrity, packageName) ? nativeIntegrity[packageName] : undefined;
	return typeof supplied === "string"
		? expectedFromSri(pin, supplied, packageName)
		: Effect.fail(errorFor(pin)({ reason: "integrityMissing", artifact: "native", subject: packageName }));
};

/**
 * Fold the `integrity` option into the pin, answering the one pin every
 * later step reads. The option's FORM is checked here, once — the type
 * admits every `IntegrityHash` form, but only a corepack `<algo>.<hex>` can
 * be compared with a pin's tail or split into an algorithm and a digest —
 * and a pin integrity that disagrees with the option is refused rather than
 * resolved by preferring either.
 *
 * A malformed option is `integrityUnverifiable`: the caller DID supply an
 * integrity, so `integrityMissing` would misreport it, and a value that
 * cannot be compared is exactly what that reason means.
 */
const settlePin = (
	pin: PackageManagerPin,
	integrity: IntegrityHashBrand | undefined,
): Effect.Effect<PackageManagerPin, PackageManagerInstallerError> =>
	Effect.gen(function* () {
		if (integrity === undefined) {
			return pin;
		}
		const option = yield* Schema.decodeUnknownEffect(CorepackIntegrityHash)(integrity).pipe(
			Effect.mapError((cause) =>
				errorFor(pin)({
					reason: "integrityUnverifiable",
					artifact: "package",
					subject: `the integrity option ${integrity} is not a corepack <algo>.<hex> hash`,
					cause,
				}),
			),
		);
		if (pin.integrity !== undefined && pin.integrity !== option) {
			return yield* Effect.fail(
				errorFor(pin)({
					reason: "integrityMismatch",
					artifact: "package",
					subject: `the pin declares ${pin.integrity}, which disagrees with the integrity option`,
					expected: option,
				}),
			);
		}
		return PackageManagerPin.make({ name: pin.name, version: pin.version, integrity: option });
	});

/**
 * The checks every install makes before any path: the one effective pin,
 * and the `requireIntegrity` strictness — a statement about the INPUTS, so
 * a cache hit does not launder an integrity-less install.
 */
const settleInstall = (
	pin: PackageManagerPin,
	options: PackageManagerInstallOptions<unknown, unknown> | undefined,
): Effect.Effect<PackageManagerPin, PackageManagerInstallerError> =>
	Effect.gen(function* () {
		const effective = yield* settlePin(pin, options?.integrity);
		if (options?.requireIntegrity === true && effective.integrity === undefined) {
			return yield* Effect.fail(errorFor(pin)({ reason: "integrityMissing", artifact: "package" }));
		}
		return effective;
	});

/**
 * Whether a cached entry's integrity record vouches for every digest this
 * call supplied: the package's when the pin carries one, the host's native
 * binary's when `nativeIntegrity` is given for a pnpm pin. A call that
 * supplies neither needs no record.
 *
 * A pnpm host with no native package cannot be compared, so it is not a hit:
 * the reinstall fails it `unsupportedPlatform`, as a fresh install would.
 */
const recordVouches = (
	view: EntryView,
	path: Path.Path,
	host: RunnerHost,
	pin: PackageManagerPin,
	directory: string,
	nativeIntegrity: Readonly<Record<string, string>> | undefined,
): Effect.Effect<boolean, PackageManagerInstallerError> =>
	Effect.gen(function* () {
		const nativeWanted = pin.name === "pnpm" && nativeIntegrity !== undefined;
		if (pin.integrity === undefined && !nativeWanted) {
			return true;
		}
		let native: string | undefined;
		if (nativeWanted) {
			const target = Option.getOrUndefined(pnpmExeTarget(host.runnerOs, host.arch, host.musl));
			if (target === undefined) {
				return false;
			}
			const expected = yield* suppliedIntegrity(pin, `${PNPM_EXE_PREFIX}${target}`, nativeIntegrity);
			native = `${expected.algorithm}.${expected.hex}`;
		}
		const record = yield* view
			.readText(path.join(directory, INTEGRITY_RECORD))
			.pipe(Effect.flatMap(decodeIntegrityRecord), Effect.option);
		return Option.match(record, {
			onNone: () => false,
			onSome: (held) =>
				(pin.integrity === undefined || held.package === pin.integrity) &&
				(native === undefined || held.native === native),
		});
	});

/**
 * The cache-hit check: whether an entry already in the cache can be answered
 * as-is, and with what. `None` sends the caller down the install path, which
 * replaces the entry through ToolInstaller's stage-and-swap: an entry whose
 * integrity record does not vouch for what this call supplied, or a pnpm
 * wrapper whose `pnpm` bin is still the placeholder, which no shim can make
 * runnable. A layout that is wrong in any other way fails typed, as before.
 */
const judgeEntry = (
	view: EntryView,
	path: Path.Path,
	host: RunnerHost,
	pin: PackageManagerPin,
	directory: string,
	nativeIntegrity: Readonly<Record<string, string>> | undefined,
): Effect.Effect<Option.Option<JudgedEntry>, PackageManagerInstallerError> =>
	Effect.gen(function* () {
		const label = `${pin.name}@${pin.version.toString()}`;
		if (!(yield* recordVouches(view, path, host, pin, directory, nativeIntegrity))) {
			yield* Effect.logInfo(
				`The cached ${label} holds no record of the integrity this install was given; reinstalling it over.`,
			);
			return Option.none();
		}
		if (pin.name === "bun") {
			const binary = bunBinaryName(host);
			yield* assertFile(view, pin, path.join(directory, binary), `cached bun binary (${binary}) is missing`);
			return Option.some({ kind: "bun", binary });
		}
		const manifest = yield* readPackageManifest(view, path, pin, directory);
		let bins = manifest.bins;
		if (Object.keys(manifest.nativePackages).length > 0) {
			// A native-binary wrapper cached by an older writer (which shimmed the
			// placeholder as a Node script) or by a foreign writer that ran no
			// lifecycle scripts still holds the placeholder.
			// A stale `exec node` shim beside it would survive `skipExisting`,
			// so the whole entry is reinstalled over rather than patched in
			// place — the install path rewrites every shim.
			const entry = bins[pin.name];
			if (entry !== undefined && (yield* isPlaceholder(view, path.join(directory, entry)))) {
				yield* Effect.logInfo(`The cached ${label} still holds pnpm's placeholder bin; reinstalling it over.`);
				return Option.none();
			}
			if (host.windows) {
				bins = nativeWindowsBins(bins);
			}
		}
		return Option.some({ kind: "registry", bins });
	});

/**
 * The shim files one bin gets, as file-name/body pairs: the extensionless
 * `#!/bin/sh` exec wrapper on POSIX; on Windows the `.cmd` wrapper for
 * `cmd.exe` and PowerShell PLUS the extensionless Git Bash sibling — Git
 * Bash does not apply `PATHEXT`, so a bare name never resolves to the
 * `.cmd`. Both flavours derive from the same target, so every distinction
 * the `.cmd` applies (pnpm's native binary vs its aliases, node-vs-
 * direct dispatch) the sibling applies identically.
 */
const shimFiles = (
	host: RunnerHost,
	name: string,
	target: string,
): ReadonlyArray<readonly [file: string, body: string]> =>
	host.windows
		? [
				[`${name}.cmd`, cmdShim(target)],
				[name, gitBashShim(target)],
			]
		: [[name, posixShim(target)]];

/** The tool-cache answer for an entry the check accepted, or an install just cached. */
const cachedAnswer = (
	path: Path.Path,
	pin: PackageManagerPin,
	directory: string,
	judged: JudgedEntry,
): CachedPackageManager =>
	CachedPackageManager.make({
		name: pin.name,
		version: pin.version.toString(),
		directory,
		...(judged.kind === "bun"
			? // The binary itself is executable; the entry directory IS the
				// addPath target and no shim is written for bun anywhere.
				{ binDir: directory, bins: { bun: path.join(directory, judged.binary) } }
			: {
					binDir: path.join(directory, SHIM_DIR),
					bins: Object.fromEntries(
						Object.entries(judged.bins).map(([name, relative]) => [name, path.join(directory, relative)]),
					),
				}),
		// A hit is answered for an integrity-carrying pin only when its record
		// matched, and an install only once its download did: either way the
		// supplied integrity was checked exactly when there was one.
		verified: pin.integrity !== undefined,
	});

/**
 * An install with the caller's `verify` applied, as `internal/verified.ts` composes it: shared by the live layer and
 * the doubles. Only a tool-cache answer is checked (a call carrying `verify` is never answered ambient by the live
 * layer), and the answer carries `replaced`.
 */
const withVerify = <E, R>(
	attempt: (
		reinstall: boolean,
	) => Effect.Effect<
		{ readonly installed: InstalledPackageManager; readonly hit: boolean },
		PackageManagerInstallerError
	>,
	evict: Effect.Effect<unknown, PackageManagerInstallerError>,
	verify: ((entry: PackageManagerEntry) => Effect.Effect<void, E, R>) | undefined,
): Effect.Effect<InstalledPackageManager, PackageManagerInstallerError | E, R> =>
	Effect.map(
		verified(
			attempt,
			evict,
			false,
			verify === undefined
				? undefined
				: ({ installed, hit }) => (installed.source === "tool-cache" ? verify({ installed, hit }) : Effect.void),
		),
		({ answer, replaced }) =>
			replaced && answer.installed.source === "tool-cache"
				? CachedPackageManager.make({ ...answer.installed, replaced: true })
				: answer.installed,
	);

const make = Effect.gen(function* () {
	const env = yield* ActionEnvironment;
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const installer = yield* ToolInstaller;

	// Resolved on the first `install` and memoized, never at construction: a
	// program that composes this layer and installs nothing reads no runner
	// variable and makes no `process.report` call. The platform comes from
	// `RUNNER_OS` and `RUNNER_ARCH`, the runner's own answers, per the
	// ToolInstaller precedent. `arch` selects the native binary target (pnpm
	// exe, bun); the CACHE path's arch segment is ToolInstaller's business,
	// asked via `installer.cachePath`. Off a runner `RUNNER_ARCH` is absent and
	// the host's `process.arch` is the honest fallback. The host libc decides
	// between pnpm's glibc and musl native binaries on linux and nothing else.
	const resolveHost = yield* Effect.cached(
		Effect.gen(function* () {
			const runnerOs = Option.getOrElse(yield* env.getOptional("RUNNER_OS"), () => "");
			const arch = yield* runnerArch(env);
			const windows = yield* isWindowsRunner(env);
			const musl = yield* Effect.sync(detectMusl);
			return { runnerOs, arch, windows, musl } satisfies RunnerHost;
		}),
	);

	const view: EntryView = {
		readText: (file) => fs.readFileString(file),
		typeAt: (file) => typeAt(fs, file),
		head: (file) =>
			Effect.scoped(Effect.flatMap(fs.open(file), (handle) => handle.readAlloc(2))).pipe(
				Effect.orElseSucceed(() => Option.none()),
			),
	};

	/**
	 * Map a ToolInstaller failure onto this surface, reason for reason: each
	 * of ToolInstaller's reasons is one of this surface's. An
	 * `integrityMismatch` keeps both digests, in this surface's `<algo>.<hex>`
	 * spelling (ToolInstaller's digest is always SHA-256, in bare hex), so the
	 * message names the mismatch. An `integrityUnverifiable` carries neither,
	 * as this surface's never does: ToolInstaller's `expected` there may be a
	 * value that is not a digest at all, and it stays on `cause`. A
	 * `layoutUnexpected`'s `binary` and `subdirectory` stay on `cause` too:
	 * they are `provisionArchive`'s, which this installer never calls, and this
	 * surface's own `layoutUnexpected` says what is missing in `subject`.
	 */
	const fromInstaller =
		(pin: PackageManagerPin, artifact: "package" | "native") =>
		(cause: ToolInstallerError): PackageManagerInstallerError => {
			switch (cause.reason) {
				case "integrityMismatch":
					return errorFor(pin)({
						reason: cause.reason,
						artifact,
						subject: cause.subject,
						...(cause.expected === undefined ? {} : { expected: `sha256.${cause.expected}` }),
						...(cause.actual === undefined ? {} : { actual: `sha256.${cause.actual}` }),
						cause,
					});
				case "integrityUnverifiable":
					return errorFor(pin)({ reason: cause.reason, artifact, subject: cause.subject, cause });
				case "placeFailed":
					// Never raised here: `place` is ToolInstaller's alone, and this installer never calls it. Mapped so the
					// switch stays total without widening this surface's reasons with one it cannot raise.
					return errorFor(pin)({ reason: "cacheFailed", subject: cause.subject, cause });
				default:
					// Every other reason is one of PackageManagerInstallFailedError's: a reason ToolInstallerError
					// adds that is not stops this compiling.
					return errorFor(pin)({ reason: cause.reason, subject: cause.subject, cause });
			}
		};

	/**
	 * {@link fromInstaller} for the extraction of an artifact fetched from
	 * `url`: an `extractFailed` names the address, redacted, rather than the
	 * temporary archive, which stays on `cause` with the tool's stderr.
	 */
	const fromExtract =
		(pin: PackageManagerPin, artifact: "package" | "native", url: string) =>
		(cause: ToolInstallerError): PackageManagerInstallerError =>
			cause.reason === "extractFailed"
				? errorFor(pin)({ reason: "extractFailed", subject: HttpRedaction.url(url), cause })
				: fromInstaller(pin, artifact)(cause);

	/**
	 * The hex digest of a downloaded file's bytes, streamed rather than
	 * buffered. `subject` is the redacted address the file was fetched from,
	 * which a failure names in place of the file's temporary path.
	 */
	const hashFile = (
		pin: PackageManagerPin,
		file: string,
		algorithm: string,
		artifact: "package" | "native",
		subject: string,
	): Effect.Effect<string, PackageManagerInstallerError> =>
		// The pin grammar admits sha1/sha256/sha384/sha512 only, all of which
		// `node:crypto` supports.
		digestFileHex(fs, file, algorithm).pipe(
			Effect.mapError((cause) => errorFor(pin)({ reason: "integrityUnverifiable", artifact, subject, cause })),
		);

	/**
	 * Verify a downloaded artifact against the settled pin's integrity,
	 * fail-closed, answering the digest it verified (`None` when there was
	 * nothing to verify against).
	 *
	 * An integrity-less pin proceeds unverified, logged at debug: it is the
	 * ordinary case (pnpm writes no integrity by default, and in-the-wild
	 * `devEngines` pins routinely carry none), the answer's `verified: false`
	 * tells the caller, and the opt-in strictness lives in `requireIntegrity`,
	 * checked before anything is downloaded.
	 *
	 * A failure names `url`, redacted, as a native-binary failure does: the
	 * address is what a reader can act on, and `file` is a temporary path.
	 */
	const verifyIntegrity = (
		pin: PackageManagerPin,
		file: string,
		url: string,
	): Effect.Effect<string | undefined, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const integrity = pin.integrity;
			if (integrity === undefined) {
				yield* Effect.logDebug(
					`The pin ${pin.toString()} carries no integrity hash and none was supplied; the downloaded artifact was not verified.`,
				);
				return undefined;
			}
			const dot = integrity.indexOf(".");
			const algorithm = integrity.slice(0, dot);
			const expectedHex = integrity.slice(dot + 1);
			// The url may carry a credential in its userinfo or query (a mirror's registry option).
			const subject = HttpRedaction.url(url);
			const actualHex = yield* hashFile(pin, file, algorithm, "package", subject);
			if (actualHex !== expectedHex) {
				return yield* Effect.fail(
					errorFor(pin)({
						reason: "integrityMismatch",
						artifact: "package",
						subject,
						expected: integrity,
						actual: `${algorithm}.${actualHex}`,
					}),
				);
			}
			return integrity;
		});

	/**
	 * Write the integrity record into a STAGED entry, before the swap, so the
	 * record lands with the entry it describes in one rename. Whatever the
	 * artifact itself put at the record's path is removed first, so an entry
	 * this installer wrote never carries a record it did not write. A failure
	 * names the record at `finalDirectory`, where the entry was to land, never
	 * its temporary staged path.
	 */
	const writeIntegrityRecord = (
		pin: PackageManagerPin,
		into: string,
		finalDirectory: string,
		record: IntegrityRecord,
	): Effect.Effect<void, PackageManagerInstallerError> => {
		const file = path.join(into, INTEGRITY_RECORD);
		return Effect.gen(function* () {
			yield* fs.remove(file, { recursive: true, force: true });
			if (record.package !== undefined || record.native !== undefined) {
				yield* fs.writeFileString(file, yield* encodeIntegrityRecord(record));
			}
		}).pipe(
			Effect.mapError((cause) =>
				errorFor(pin)({ reason: "cacheFailed", subject: path.join(finalDirectory, INTEGRITY_RECORD), cause }),
			),
		);
	};

	/**
	 * The ambient `npm --version`, or `None` when the probe cannot answer.
	 *
	 * A failed probe is not an error — there is nothing a caller could do about
	 * it that the dist path does not already do. The child gets the action's
	 * environment less the action's and the step's private variables.
	 */
	const ambientNpmVersion = (host: RunnerHost): Effect.Effect<Option.Option<string>> =>
		Effect.gen(function* () {
			const child = ChildEnv.withhold(yield* env.all, {
				...ChildEnv.actionAndStepPrivate,
				// Only `win32` changes how a name matches; every other platform
				// compares names exactly, so the runner's OS is all it needs.
				platform: host.windows ? "win32" : "linux",
			});
			// `forceKillAfter`: an interrupted install must not wait without limit on an `npm` that ignores `SIGTERM`.
			const result = yield* Effect.result(
				spawner.string(ChildProcess.make("npm", ["--version"], { ...child, forceKillAfter: FORCE_KILL_AFTER })),
			);
			return result._tag === "Success" ? Option.some(result.success.trim()) : Option.none();
		});

	/**
	 * Write the shim files of every bin into `<into>/.bin`, each naming
	 * `<finalDirectory>/<relative>` — the POSIX exec wrapper, or on Windows
	 * BOTH the `.cmd` wrapper and its extensionless Git Bash sibling.
	 *
	 * @remarks
	 * `into` and `finalDirectory` are DIFFERENT on the install path on purpose:
	 * the shims are written into the *staged* tree so they are part of the entry
	 * ToolInstaller renames into place (the cache only ever contains complete
	 * entries), while their contents must name the *final* cache path the entry
	 * is about to land at. On the cache-hit regeneration path the two coincide.
	 * A failure names the shim under `finalDirectory` for the same reason, so
	 * it never names a temporary path.
	 * When `skipExisting` is set, a shim file already present is left untouched,
	 * file by file — the regeneration path must not rewrite what another writer
	 * owns, but it does add a sibling a previous version never wrote.
	 */
	const writeShims = (
		host: RunnerHost,
		pin: PackageManagerPin,
		into: string,
		finalDirectory: string,
		bins: Record<string, string>,
		options: { readonly skipExisting: boolean },
	): Effect.Effect<void, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const shimDir = path.join(into, SHIM_DIR);
			const cacheError = (subject: string) => (cause: unknown) =>
				errorFor(pin)({ reason: "cacheFailed", subject, cause });
			const landing = path.join(finalDirectory, SHIM_DIR);
			yield* fs.makeDirectory(shimDir, { recursive: true }).pipe(Effect.mapError(cacheError(landing)));
			for (const [name, relative] of Object.entries(bins)) {
				for (const [file, body] of shimFiles(host, name, path.join(finalDirectory, relative))) {
					const shim = path.join(shimDir, file);
					const failed = cacheError(path.join(landing, file));
					if (options.skipExisting) {
						if ((yield* typeAt(fs, shim)) === "File") {
							continue;
						}
					}
					yield* fs.writeFileString(shim, body).pipe(Effect.mapError(failed));
					if (!host.windows) {
						yield* fs.chmod(shim, 0o755).pipe(Effect.mapError(failed));
					}
				}
			}
		});

	/**
	 * The record for a directory already in the cache, regenerating absent
	 * shims — or `None` when {@link judgeEntry} sends it down the install path.
	 */
	const cachedRecord = (
		host: RunnerHost,
		pin: PackageManagerPin,
		directory: string,
		nativeIntegrity: Readonly<Record<string, string>> | undefined,
	): Effect.Effect<Option.Option<InstalledPackageManager>, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const judged = yield* judgeEntry(view, path, host, pin, directory, nativeIntegrity);
			if (Option.isNone(judged)) {
				return Option.none();
			}
			if (judged.value.kind === "registry") {
				// The tool cache is shared: this entry may have been written by the
				// runner image, a setup-* action, or a previous version of this
				// module, none of which write shims. Regenerate what is missing —
				// best-effort, but a failure to write is a typed cacheFailed, not a
				// silent hole in the PATH contract.
				yield* writeShims(host, pin, directory, directory, judged.value.bins, { skipExisting: true });
			}
			return Option.some(cachedAnswer(path, pin, directory, judged.value));
		});

	/**
	 * The expected integrity of a native package as its registry packument
	 * declares it for the exact version — fail-closed: a packument that cannot
	 * be read, parsed, or that lists no usable SRI is `integrityUnverifiable`,
	 * naming the packument url.
	 */
	const registryIntegrity = (
		pin: PackageManagerPin,
		packageName: string,
		version: string,
		registry: string,
	): Effect.Effect<ExpectedDigest, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const packumentUrl = `${registry}/${packageName}/${version}`;
			const packumentFile = yield* installer.download(packumentUrl).pipe(Effect.mapError(fromInstaller(pin, "native")));
			// The registry option may carry a credential in its userinfo or query, and the url names it on every error.
			const subject = HttpRedaction.url(packumentUrl);
			const unverifiable = (cause: unknown) =>
				errorFor(pin)({ reason: "integrityUnverifiable", artifact: "native", subject, cause });
			const packument = yield* fs.readFileString(packumentFile).pipe(
				Effect.mapError(unverifiable),
				Effect.flatMap((raw) => decodePackument(raw).pipe(Effect.mapError(unverifiable))),
			);
			return yield* expectedFromSri(pin, packument.dist?.integrity, subject);
		});

	/**
	 * pnpm's native overlay, done here because the installer never runs the
	 * lifecycle script that does it upstream: pick the host's `@pnpm/exe.*`
	 * package from the wrapper's optional dependencies, fetch its tarball from
	 * the SAME registry the wrapper came from, verify it against the caller's
	 * `nativeIntegrity` entry when one was supplied or else the registry's own
	 * `dist.integrity` (fail-closed either way — this is a second artifact the
	 * pin never named, so there is no integrity-less posture to honor), and copy
	 * the executable over the placeholder in the STAGED wrapper, where `dist/`
	 * sits beside it as the binary expects. Answers the bins as they should be
	 * shimmed and recorded — retargeted to `.exe` on Windows, as upstream does —
	 * and the native digest it verified, for the integrity record. A failure
	 * to write into the staged wrapper names the file under `finalDirectory`,
	 * where the entry is to land.
	 */
	const overlayNativeBinary = (
		host: RunnerHost,
		pin: PackageManagerPin,
		packageDir: string,
		finalDirectory: string,
		{ bins, nativePackages }: PackageManifest,
		{ registry, nativeIntegrity }: RegistrySource,
	): Effect.Effect<{ readonly bins: Record<string, string>; readonly native: string }, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const { runnerOs, arch, windows } = host;
			const target = Option.getOrUndefined(pnpmExeTarget(runnerOs, arch, host.musl));
			const packageName = target === undefined ? undefined : `${PNPM_EXE_PREFIX}${target}`;
			const nativeVersion = packageName === undefined ? undefined : nativePackages[packageName];
			if (target === undefined || packageName === undefined || nativeVersion === undefined) {
				return yield* Effect.fail(
					errorFor(pin)({ reason: "unsupportedPlatform", subject: `${runnerOs || "unknown"}/${arch}` }),
				);
			}
			// The wrapper's own release pins its native package to the wrapper's
			// version, so anything else is a malformed manifest — and this string
			// is about to be spliced into two registry urls, so it is the pin's
			// version (already validated by the pin grammar) that goes there, never
			// the manifest's bytes.
			if (nativeVersion !== pin.version.toString()) {
				return yield* Effect.fail(
					errorFor(pin)({
						reason: "layoutUnexpected",
						subject: `${packageName} is pinned at ${nativeVersion}, not the wrapper's ${pin.version.toString()}`,
					}),
				);
			}
			const placeholder = bins[pin.name];
			if (placeholder === undefined) {
				return yield* Effect.fail(
					errorFor(pin)({ reason: "layoutUnexpected", subject: `package.json names no ${pin.name} bin to overlay` }),
				);
			}

			// The expected integrity, settled before the 36 MB tarball is fetched.
			// A caller-supplied map (the lockfile's record) is the authority when
			// present and the packument is never asked; otherwise the registry's
			// own packument vouches for the exact version. Either source that
			// cannot vouch for the bytes ends the install before they are fetched.
			const expected =
				nativeIntegrity === undefined
					? yield* registryIntegrity(pin, packageName, nativeVersion, registry)
					: yield* suppliedIntegrity(pin, packageName, nativeIntegrity);

			const tarballUrl = `${registry}/${packageName}/-/exe.${target}-${nativeVersion}.tgz`;
			const archive = yield* installer.download(tarballUrl).pipe(Effect.mapError(fromInstaller(pin, "native")));
			const tarballSubject = HttpRedaction.url(tarballUrl);
			const actualHex = yield* hashFile(pin, archive, expected.algorithm, "native", tarballSubject);
			const native = `${expected.algorithm}.${expected.hex}`;
			if (actualHex !== expected.hex) {
				return yield* Effect.fail(
					errorFor(pin)({
						reason: "integrityMismatch",
						artifact: "native",
						subject: tarballSubject,
						expected: native,
						actual: `${expected.algorithm}.${actualHex}`,
					}),
				);
			}
			const extracted = yield* installer
				.extractTar(archive)
				.pipe(Effect.mapError(fromExtract(pin, "native", tarballUrl)));
			const nativeName = windows ? "pnpm.exe" : "pnpm";
			const nativeFile = path.join(extracted, "package", nativeName);
			yield* assertFile(view, pin, nativeFile, `package/${nativeName} is missing from the ${packageName} tarball`);

			// A failure names the file where the entry was to land, never the staged temporary path.
			const cacheError = (file: string) => (cause: unknown) =>
				errorFor(pin)({
					reason: "cacheFailed",
					subject: path.join(finalDirectory, path.relative(packageDir, file)),
					cause,
				});
			if (windows) {
				// Mirrors the wrapper's own install script: the binary lands as
				// `<name>.exe` AND over the extensionless placeholder for each bin
				// (a pre-existing shim may still name the latter), and `bin` is
				// repointed at the `.exe` twins.
				for (const name of PNPM_NATIVE_BIN_NAMES) {
					const relative = bins[name];
					if (relative === undefined) {
						continue;
					}
					for (const destination of [path.join(packageDir, relative), path.join(packageDir, `${relative}.exe`)]) {
						yield* fs.copyFile(nativeFile, destination).pipe(Effect.mapError(cacheError(destination)));
					}
				}
				return { bins: nativeWindowsBins(bins), native };
			}
			const destination = path.join(packageDir, placeholder);
			yield* fs.copyFile(nativeFile, destination).pipe(Effect.mapError(cacheError(destination)));
			// The overlaid binary and the `#!/bin/sh` alias bins are exec'd
			// directly by their shims, so every non-Node bin needs the executable
			// bit — which tar extraction does not reliably carry (the bun rule).
			for (const relative of Object.values(bins)) {
				if (!isNodeScript(relative)) {
					const file = path.join(packageDir, relative);
					yield* fs.chmod(file, 0o755).pipe(Effect.mapError(cacheError(file)));
				}
			}
			return { bins, native };
		});

	/** Download bun's per-platform zip from GitHub releases and cache its directory. */
	const installBun = (
		host: RunnerHost,
		pin: PackageManagerPin,
	): Effect.Effect<InstalledPackageManager, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const version = pin.version.toString();
			const target = Option.getOrUndefined(bunTarget(host.runnerOs, host.arch));
			if (target === undefined) {
				return yield* Effect.fail(
					errorFor(pin)({ reason: "unsupportedPlatform", subject: `${host.runnerOs || "unknown"}/${host.arch}` }),
				);
			}
			const url = `https://github.com/oven-sh/bun/releases/download/bun-v${version}/${target}.zip`;
			const archive = yield* installer.download(url).pipe(Effect.mapError(fromInstaller(pin, "package")));
			// No corepack authority exists for bun (corepack does not manage it), so
			// an integrity-carrying bun pin verifies against the downloaded zip —
			// which makes such a pin inherently platform-specific.
			const verified = yield* verifyIntegrity(pin, archive, url);
			const extracted = yield* installer.extractZip(archive).pipe(Effect.mapError(fromExtract(pin, "package", url)));
			const entry = path.join(extracted, target);
			const binaryName = bunBinaryName(host);
			const binary = path.join(entry, binaryName);
			// Where the entry lands: a failure below names it, never the staged temporary path.
			const finalDirectory = installer.cachePath(pin.name, version);
			yield* assertFile(view, pin, binary, `${target}/${binaryName} is missing from the zip`);
			if (!host.windows) {
				// The zip does not reliably carry the executable bit through every
				// extractor; the cached binary must be invokable as-is.
				yield* fs
					.chmod(binary, 0o755)
					.pipe(
						Effect.mapError((cause) =>
							errorFor(pin)({ reason: "cacheFailed", subject: path.join(finalDirectory, binaryName), cause }),
						),
					);
			}
			// The zip's `bun-<target>/` directory is the entry: the binary and the
			// integrity record land together in one swap.
			yield* writeIntegrityRecord(pin, entry, finalDirectory, verified === undefined ? {} : { package: verified });
			const directory = yield* installer
				.cacheDir(entry, pin.name, version)
				.pipe(Effect.mapError(fromInstaller(pin, "package")));
			return cachedAnswer(path, pin, directory, { kind: "bun", binary: binaryName });
		});

	/** Download a registry tarball, verify, extract, shim, and cache the package dir. */
	const installFromRegistry = (
		host: RunnerHost,
		pin: PackageManagerPin,
		source: RegistrySource,
	): Effect.Effect<InstalledPackageManager, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const { name } = pin;
			const version = pin.version.toString();
			const url = registryTarballUrl(name, version, source.registry);
			const archive = yield* installer.download(url).pipe(Effect.mapError(fromInstaller(pin, "package")));
			// npm and pnpm pins hash the registry tarball's bytes.
			const verified = yield* verifyIntegrity(pin, archive, url);
			const extracted = yield* installer.extractTar(archive).pipe(Effect.mapError(fromExtract(pin, "package", url)));
			const packageDir = path.join(extracted, "package");
			if ((yield* typeAt(fs, packageDir)) !== "Directory") {
				return yield* Effect.fail(
					errorFor(pin)({ reason: "layoutUnexpected", subject: "tarball has no package/ root" }),
				);
			}
			const manifest = yield* readPackageManifest(view, path, pin, packageDir);
			const destination = installer.cachePath(name, version);
			// pnpm's native-binary layout, detected by what the manifest declares
			// rather than by major: the `pnpm` bin is a placeholder for a native
			// binary that ships as an `@pnpm/exe.*` optional dependency and is
			// overlaid here.
			const overlaid =
				Object.keys(manifest.nativePackages).length > 0
					? yield* overlayNativeBinary(host, pin, packageDir, destination, manifest, source)
					: { bins: manifest.bins, native: undefined };
			// Shims and the integrity record are written into the STAGED tree, so
			// they are part of what ToolInstaller renames into place — never a
			// post-swap mutation — and the shims name the FINAL cache path, asked
			// of the installer itself so it is the very answer `cacheDir` lands at
			// (no second derivation of root or arch here, and nothing to guard
			// against). The ordering is load-bearing twice over: `cacheDir`
			// CONSUMES `packageDir`, so nothing may be written to or read from it
			// after that call.
			yield* writeShims(host, pin, packageDir, destination, overlaid.bins, { skipExisting: false });
			yield* writeIntegrityRecord(pin, packageDir, destination, {
				...(verified === undefined ? {} : { package: verified }),
				...(overlaid.native === undefined ? {} : { native: overlaid.native }),
			});
			const directory = yield* installer
				.cacheDir(packageDir, name, version)
				.pipe(Effect.mapError(fromInstaller(pin, "package")));
			return cachedAnswer(path, pin, directory, { kind: "registry", bins: overlaid.bins });
		});

	/**
	 * One install without its `verify`: the spanned part, which fails with this surface's own error alone. `reinstall`
	 * skips the cache lookup, and `ambient` says whether an npm pin may be answered by the runner's own npm. Answers
	 * whether the answer was a hit.
	 */
	// The span ends with a stand-in: an extraction failure's ToolInstallerError, on `cause`, carries what the tool
	// printed, and a span hands its exit to the tracer.
	const installOnce = unveiled(
		Effect.fn("effected.github_actions.PackageManagerInstaller.install")(function* (
			pin: PackageManagerPin,
			options: PackageManagerInstallOptions<unknown, unknown> | undefined,
			reinstall: boolean,
		) {
			const version = pin.version.toString();
			yield* Effect.annotateCurrentSpan({ [Attr.packageManagerName]: pin.name, [Attr.packageManagerVersion]: version });

			// Settle ONE effective pin: the `integrity` option folded into the pin
			// (see PackageManagerInstallOptions.integrity for the rules). Everything
			// downstream reads only `effective`.
			const effective = yield* settleInstall(pin, options);
			const host = yield* resolveHost;

			if (!reinstall) {
				const cached = yield* installer.find(effective.name, version);
				if (Option.isSome(cached)) {
					const record = yield* cachedRecord(host, effective, cached.value, options?.nativeIntegrity);
					if (Option.isSome(record)) {
						return { installed: record.value, hit: true };
					}
					// A hit that cannot be answered as-is falls through and is reinstalled over.
				}
			}

			// Every Node toolchain ships npm; when the ambient one is already the
			// pinned version there is nothing to download. A failed probe falls
			// through to the dist path rather than failing. `allowAmbient: false`
			// suppresses the probe entirely — the run is replacing node, so the
			// runner's npm is about to be shadowed and its answer is not the npm
			// that will execute (see PackageManagerInstallOptions.allowAmbient). A
			// pin carrying an integrity suppresses it too: the runner's npm is not an
			// artifact this installer hashed, so it cannot answer a verified pin. So
			// does a `verify`: the runner's npm is not an entry that can be evicted.
			if (
				effective.name === "npm" &&
				effective.integrity === undefined &&
				options?.allowAmbient !== false &&
				options?.verify === undefined
			) {
				const probed = yield* ambientNpmVersion(host);
				if (Option.isSome(probed) && probed.value === version) {
					return {
						installed: AmbientPackageManager.make({ name: effective.name, version, bins: { npm: "npm", npx: "npx" } }),
						hit: false,
					};
				}
			}

			const installed =
				effective.name === "bun"
					? yield* installBun(host, effective)
					: yield* installFromRegistry(host, effective, {
							registry: (options?.registry ?? DEFAULT_REGISTRY).replace(/\/+$/, ""),
							nativeIntegrity: options?.nativeIntegrity,
						});
			return { installed, hit: false };
		}, veil(packageManagerStandIn)),
	);

	const install = <E = never, R = never>(
		pin: PackageManagerPin,
		options?: PackageManagerInstallOptions<E, R>,
	): Effect.Effect<InstalledPackageManager, PackageManagerInstallerError | E, R> =>
		withVerify(
			(reinstall) => installOnce(pin, options, reinstall),
			installer.remove(pin.name, pin.version.toString()).pipe(Effect.mapError(fromInstaller(pin, "package"))),
			options?.verify,
		);

	return { install } satisfies PackageManagerInstallerShape;
});

const dies = unstubbed("PackageManagerInstaller.makeTest");

/** A seeded entry's files, read the way the live layer reads a real entry. */
const seededView = (directory: string, files: Readonly<Record<string, string>>): EntryView => {
	const relativeOf = (file: string): string | undefined =>
		file === directory ? "" : file.startsWith(`${directory}/`) ? file.slice(directory.length + 1) : undefined;
	const contents = (file: string): string | undefined => {
		const relative = relativeOf(file);
		return relative !== undefined && Object.hasOwn(files, relative) ? files[relative] : undefined;
	};
	// The failure is the cause a missing manifest's `layoutUnexpected` keeps.
	const readText = (file: string): Effect.Effect<string, string> => {
		const found = contents(file);
		return found === undefined ? Effect.fail(`${file} is not in the seeded entry`) : Effect.succeed(found);
	};
	return {
		readText,
		typeAt: (file) =>
			Effect.sync(() => {
				const relative = relativeOf(file);
				if (relative === undefined) {
					return undefined;
				}
				if (relative === "" || Object.keys(files).some((held) => held.startsWith(`${relative}/`))) {
					return "Directory";
				}
				return Object.hasOwn(files, relative) ? "File" : undefined;
			}),
		head: (file) =>
			Effect.map(
				Effect.option(readText(file)),
				Option.map((text) => new TextEncoder().encode(text).slice(0, 2)),
			),
	};
};

/**
 * The cache model both doubles share: the live layer's checks over the seeded
 * entries, answering `None` where the live layer would take the install path.
 * An install of a declared `installs` entry and an eviction change the model.
 */
const cacheModel = (
	seeded: ReadonlyArray<PackageManagerInstallerTestEntry>,
	options: PackageManagerInstallerTestOptions,
) => {
	// A copy, so an install or an eviction changes the model without touching the caller's array.
	const entries = [...seeded];
	// The entries' locations are the ToolInstaller double's, so the two
	// doubles agree on where a seeded manager lives.
	const tools = ToolInstaller.makeTest({}, { cached: [], arch: options.arch, root: options.root });
	const runnerOs = options.runnerOs ?? "Linux";
	const host: RunnerHost = {
		runnerOs,
		arch: options.arch ?? process.arch,
		windows: runnerOs.toLowerCase() === "windows",
		musl: false,
	};
	const indexOf = (name: string, version: string) =>
		entries.findIndex((held) => held.name === name && held.version === version);
	const answer = (
		pin: PackageManagerPin,
		installOptions: PackageManagerInstallOptions<unknown, unknown> | undefined,
	): Effect.Effect<Option.Option<CachedPackageManager>, PackageManagerInstallerError> =>
		Effect.gen(function* () {
			const effective = yield* settleInstall(pin, installOptions);
			const version = effective.version.toString();
			const entry = entries[indexOf(effective.name, version)];
			if (entry === undefined) {
				return Option.none();
			}
			const directory = tools.cachePath(effective.name, version);
			// The record is seeded in the live layer's own encoding, so the
			// check reads it exactly as it reads one an install wrote.
			const { package: verifiedPackage, native } = entry.verified ?? {};
			const record =
				entry.verified === undefined
					? undefined
					: yield* Effect.orDie(
							encodeIntegrityRecord({
								...(verifiedPackage === undefined ? {} : { package: verifiedPackage }),
								...(native === undefined ? {} : { native }),
							}),
						);
			const files = record === undefined ? (entry.files ?? {}) : { ...entry.files, [INTEGRITY_RECORD]: record };
			const path = yield* Path.Path;
			const judged = yield* judgeEntry(
				seededView(directory, files),
				path,
				host,
				effective,
				directory,
				installOptions?.nativeIntegrity,
			);
			return Option.map(judged, (accepted) => cachedAnswer(path, effective, directory, accepted));
		}).pipe(Effect.provide(Path.layer));
	/**
	 * Install the `installs` entry declared for the pin's manager and version, when there is one: it joins the model
	 * with the integrity record the live install would write (the pin's integrity, and pnpm's native digest when the
	 * call supplies `nativeIntegrity`) unless it declares its own, and is answered as a hit would be. `None` when none is
	 * declared, and otherwise the answer with the files the install left. An entry the live check would not accept is
	 * the test's own setup failing: it dies.
	 */
	const install = (
		pin: PackageManagerPin,
		installOptions: PackageManagerInstallOptions<unknown, unknown> | undefined,
	): Effect.Effect<
		Option.Option<{
			readonly installed: CachedPackageManager;
			readonly files: PackageManagerInstallerTestEntry["files"];
		}>,
		PackageManagerInstallerError
	> =>
		Effect.gen(function* () {
			const effective = yield* settleInstall(pin, installOptions);
			const version = effective.version.toString();
			const declared = options.installs?.find((held) => held.name === effective.name && held.version === version);
			if (declared === undefined) {
				return Option.none();
			}
			let native: string | undefined;
			if (effective.name === "pnpm" && installOptions?.nativeIntegrity !== undefined) {
				const target = Option.getOrUndefined(pnpmExeTarget(host.runnerOs, host.arch, host.musl));
				if (target === undefined) {
					return yield* Effect.fail(
						errorFor(effective)({
							reason: "unsupportedPlatform",
							subject: `${host.runnerOs || "unknown"}/${host.arch}`,
						}),
					);
				}
				const expected = yield* suppliedIntegrity(
					effective,
					`${PNPM_EXE_PREFIX}${target}`,
					installOptions.nativeIntegrity,
				);
				native = `${expected.algorithm}.${expected.hex}`;
			}
			const installed: PackageManagerInstallerTestEntry = {
				...declared,
				verified: declared.verified ?? {
					...(effective.integrity === undefined ? {} : { package: effective.integrity }),
					...(native === undefined ? {} : { native }),
				},
			};
			const index = indexOf(effective.name, version);
			if (index === -1) {
				entries.push(installed);
			} else {
				entries[index] = installed;
			}
			const answered = yield* answer(pin, installOptions);
			if (Option.isNone(answered)) {
				return yield* Effect.die(
					`PackageManagerInstaller double: the installs entry for ${effective.name}@${version} is not one the live layer would answer`,
				);
			}
			return Option.some({ installed: answered.value, files: declared.files });
		});
	/** Evict the pin's entry from the model, answering where it was, or `undefined` when there was none. */
	const evict = (pin: PackageManagerPin): string | undefined => {
		const version = pin.version.toString();
		const index = indexOf(pin.name, version);
		if (index === -1) {
			return undefined;
		}
		entries.splice(index, 1);
		return tools.cachePath(pin.name, version);
	};
	return { tools, host, answer, install, evict };
};

/** What {@link PackageManagerInstaller.layerTestOnDisk} adds to the double's model: the files on disk. */
interface PackageManagerTestDisk {
	/** Replace the directory at an entry's path with the entry's files, as an install's swap does. */
	readonly install: (directory: string, files: Readonly<Record<string, string>> | undefined) => Effect.Effect<void>;
	/** Delete an evicted entry's directory. */
	readonly erase: (directory: string) => Effect.Effect<void>;
	/** Write the `.bin` shims the live cache-hit path writes for an answer, on the double's host. */
	readonly shims: (host: RunnerHost, installed: CachedPackageManager) => Effect.Effect<void>;
}

/** An install's options without `verify`, for the `install` override the double hands the install path to. */
const withoutVerify = (
	options: PackageManagerInstallOptions<unknown, unknown> | undefined,
): PackageManagerInstallOptions | undefined => {
	if (options === undefined) {
		return undefined;
	}
	const { verify: _verify, ...rest } = options;
	return rest;
};

/**
 * The double both {@link PackageManagerInstaller.makeTest} and {@link PackageManagerInstaller.layerTestOnDisk} answer.
 * Without `options.cached`, the `install` override answers every call, and `verify` runs over it as a fresh install.
 */
const testDouble = (
	overrides: PackageManagerInstallerTestOverrides,
	options: PackageManagerInstallerTestOptions,
	disk: PackageManagerTestDisk | undefined,
): PackageManagerInstallerShape => {
	const installPath = (
		pin: PackageManagerPin,
		installOptions: PackageManagerInstallOptions<unknown, unknown> | undefined,
	): Effect.Effect<InstalledPackageManager, PackageManagerInstallerError> =>
		overrides.install === undefined ? dies("install") : overrides.install(pin, withoutVerify(installOptions));
	if (options.cached === undefined) {
		// No cache to evict from: the override's answer is checked as a fresh install.
		return {
			install: <E = never, R = never>(pin: PackageManagerPin, installOptions?: PackageManagerInstallOptions<E, R>) =>
				withVerify(
					() => Effect.map(installPath(pin, installOptions), (installed) => ({ installed, hit: false })),
					Effect.void,
					installOptions?.verify,
				),
		};
	}
	const model = cacheModel(options.cached, options);
	const toolCache = (installed: CachedPackageManager) =>
		Effect.as(disk === undefined ? Effect.void : disk.shims(model.host, installed), installed);
	return {
		install: <E = never, R = never>(pin: PackageManagerPin, installOptions?: PackageManagerInstallOptions<E, R>) =>
			withVerify(
				(reinstall) =>
					Effect.gen(function* () {
						if (!reinstall) {
							const hit = yield* model.answer(pin, installOptions);
							if (Option.isSome(hit)) {
								return { installed: yield* toolCache(hit.value), hit: true };
							}
						}
						const declared = yield* model.install(pin, installOptions);
						if (Option.isSome(declared)) {
							const { installed, files } = declared.value;
							if (disk !== undefined) {
								yield* disk.install(installed.directory, files);
							}
							return { installed: yield* toolCache(installed), hit: false };
						}
						return { installed: yield* installPath(pin, installOptions), hit: false };
					}),
				Effect.suspend(() => {
					const directory = model.evict(pin);
					return directory === undefined || disk === undefined ? Effect.void : disk.erase(directory);
				}),
				installOptions?.verify,
			),
	};
};

/** {@link PackageManagerInstaller.show}'s line, before the final fold and neutralize. */
const showError = (error: PackageManagerInstallerError): string => {
	const artifact = error.artifact === undefined ? "" : ` (${error.artifact})`;
	const subject = error.subject === undefined ? "" : ` ${quotedSubject(error.subject)}`;
	const expected = error.expected === undefined ? "" : `: expected ${token(error.expected)}`;
	const actual = error.actual === undefined ? "" : `, got ${token(error.actual)}`;
	return `${error.reason}: ${error.name}@${token(error.version)}${artifact}${subject}${expected}${actual}`;
};

/**
 * First-class exact-version package-manager provisioning on a GitHub runner.
 *
 * @remarks
 * Takes a corepack pin (`@effected/npm`'s `PackageManagerPin`) and answers
 * with an installed manager: tool-cache `find` first, then — for an npm pin
 * with no integrity — an ambient `npm --version` probe (every Node toolchain
 * ships npm), and only then the manager's own dist: npm and pnpm from their
 * registry tarballs, bun from its per-platform GitHub-release zip. An install
 * with an expected integrity — the pin's `+<integrity>` tail or the
 * `integrity` option — is verified fail-closed against what corepack itself
 * hashes, and is never answered by the runner's own npm; one without proceeds
 * unverified, logged at debug and answered with `verified: false`, unless
 * `requireIntegrity` says otherwise. An install that
 * verified a digest records it in the cached entry, and a later hit for a
 * call carrying an integrity is answered only when that record matches.
 *
 * Every tool-cache answer carries a `binDir` a consumer can hand straight to
 * `ActionOutputs.addPath`: the npm-registry managers get a `.bin` directory
 * of executable shims written as part of the cached entry, bun's entry is its
 * own `binDir`. Caching goes through {@link ToolInstaller}, so the
 * stage-then-swap invariant holds here for free — shims and the integrity
 * record included, the tool cache only ever contains complete package
 * managers.
 *
 * A prerelease of a supported package-manager major (`pnpm@12.1.0-rc.2`)
 * installs exactly like a release, provided its artifact has the layout the
 * installer requires:
 * which provisioning path applies is decided by what the artifact declares
 * (for pnpm, an `@pnpm/exe.*` optional dependency), never by the version's
 * major or prerelease, and the prerelease string is carried verbatim into
 * the registry urls, the cache path and the integrity checks.
 *
 * The pin is the whole contract: the installer provisions exactly the named
 * version and does not read the artifact's `engines.node` against the
 * runner's node. A pin whose engines the runner does not satisfy (npm 12 on
 * a node below `^22.22.2 || ^24.15.0 || >=26.0.0`) still installs and still
 * runs — npm itself warns (`npm warn cli npm v12.0.2 does not support ...`)
 * on every invocation and carries on (`lib/cli/entry.js`), so the
 * mismatch is visible in the job log but is not a typed failure here.
 * Keeping node and the manager pins coherent is the consumer's call, made
 * where it pins node.
 *
 * @example
 * ```ts
 * import { ActionOutputs, PackageManagerInstaller } from "@effected/github-actions";
 * import { PackageManagerPin } from "@effected/npm";
 * import { Effect } from "effect";
 *
 * const provision = Effect.gen(function* () {
 *   const installer = yield* PackageManagerInstaller;
 *   const outputs = yield* ActionOutputs;
 *   const pin = yield* PackageManagerPin.parse("pnpm@12.10.1");
 *   const installed = yield* installer.install(pin);
 *   if (installed.source === "tool-cache") {
 *     yield* outputs.addPath(installed.binDir);
 *   }
 * });
 * ```
 *
 * @public
 */
export class PackageManagerInstaller extends Context.Service<PackageManagerInstaller, PackageManagerInstallerShape>()(
	"@effected/github-actions/PackageManagerInstaller",
) {
	/**
	 * The live installer, caching through {@link ToolInstaller}.
	 *
	 * @remarks
	 * Fails with {@link (PackageManagerInstallerError:type)}; requires the runner's
	 * environment, a filesystem, `Path`, a child-process spawner and a
	 * `ToolInstaller`. Building it reads nothing: `RUNNER_OS`, `RUNNER_ARCH`
	 * and the host libc are read on the first `install` and kept for the
	 * layer's lifetime.
	 */
	static readonly layer: Layer.Layer<
		PackageManagerInstaller,
		never,
		ActionEnvironment | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | ToolInstaller
	> = Layer.effect(this, make);

	/**
	 * A test double. The unstubbed member dies rather than reporting an install
	 * that did not happen.
	 *
	 * @remarks
	 * **The cache model.** Pass `options.cached` to seed a tool cache, and
	 * `install` answers a hit from it through the live layer's own checks: the
	 * effective pin and `requireIntegrity`, then the cache-hit check over the
	 * entry's seeded `files` (the manifest, its bins, pnpm's placeholder, bun's
	 * binary) and, for a call carrying an integrity or `nativeIntegrity`, the
	 * entry's `verified` record. An accepted entry answers a
	 * `CachedPackageManager` at {@link ToolInstaller.makeTest}'s cache path,
	 * with `verified` set as the live layer sets it; no shim is written. A
	 * layout the live layer fails typed fails the same way here. Anything else
	 * — no entry, or one the live layer would reinstall over — takes the
	 * install path. That is the `installs` entry declared for the manager and
	 * version when there is one: it joins the model with the integrity record
	 * the live install would write (unless it declares its own `verified`) and
	 * is answered as an accepted hit is, so a later call hits it; an entry the
	 * live check would not accept dies. Otherwise it is the `install` override
	 * when one is given, handed the call's options without `verify`, and dies
	 * naming it when there is none. A `verify` runs as in the live layer, on
	 * the hit and on the fresh answer, and a hit that fails it is evicted from
	 * the model and installed once more. The double never probes an ambient
	 * npm. Without `cached`, the `install` override answers every call, handed
	 * the options without `verify`, and a `verify` runs over its answer as over
	 * a fresh install: one that fails it fails the call, and nothing is
	 * evicted.
	 *
	 * **The override** is a plain function, with no type parameters; see
	 * {@link PackageManagerInstallerTestOverrides}.
	 */
	static readonly makeTest = (
		overrides: PackageManagerInstallerTestOverrides = {},
		options: PackageManagerInstallerTestOptions = {},
	): PackageManagerInstallerShape => testDouble(overrides, options, undefined);

	/** {@link PackageManagerInstaller.makeTest} behind `Layer.succeed`. */
	static readonly layerTest = (
		overrides: PackageManagerInstallerTestOverrides = {},
		options: PackageManagerInstallerTestOptions = {},
	): Layer.Layer<PackageManagerInstaller> =>
		Layer.succeed(PackageManagerInstaller, PackageManagerInstaller.makeTest(overrides, options));

	/**
	 * {@link PackageManagerInstaller.makeTest}'s cache model with its entries on
	 * disk under `options.root`, for a test that runs what it was handed.
	 *
	 * @remarks
	 * Building the layer writes every seeded entry's `files` at the double's
	 * cache path under `root` (`<root>/<name>/<version>/<arch>`), each file
	 * mode `0o755` so a seeded bin runs as written. A hit is judged exactly as
	 * `makeTest` judges it, and an accepted registry entry then gets its
	 * `.bin` shims written as the live layer's cache-hit path writes them
	 * (leaving a shim the seeded files already hold), so the answer's
	 * `binDir/<name>` and every path in `bins` exist. A bun entry's `binDir`
	 * is the entry itself, as live. Anything else takes the install path, as
	 * in `makeTest`: an `installs` entry replaces the entry's directory with
	 * its `files` and gets its shims, so "cached without its bin, installed
	 * again, then run" needs no hand-staged directory, and a `verify` that
	 * evicts a hit deletes its directory. A shim, an installed file or an
	 * eviction that cannot be written or deleted dies: it is the test's own
	 * setup failing, not an install.
	 *
	 * `root` is required, so the double never writes into the runner's own
	 * tool cache. Give it a scratch directory, or provide `@effected/memfs`
	 * for a test that only reads the files back. The seeded integrity record
	 * is not written: the double judges `verified` from the seed, as
	 * `makeTest` does.
	 */
	static readonly layerTestOnDisk = (
		overrides: PackageManagerInstallerTestOverrides,
		options: PackageManagerInstallerTestOptions & { readonly root: string },
	): Layer.Layer<PackageManagerInstaller, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
		Layer.effect(
			PackageManagerInstaller,
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const write = (directory: string, files: Readonly<Record<string, string>> | undefined) =>
					Effect.gen(function* () {
						yield* fs.makeDirectory(directory, { recursive: true });
						for (const [relative, contents] of Object.entries(files ?? {})) {
							const file = path.join(directory, ...relative.split("/"));
							yield* fs.makeDirectory(path.dirname(file), { recursive: true });
							yield* fs.writeFileString(file, contents, { mode: 0o755 });
						}
					});
				const erase = (directory: string) => fs.remove(directory, { recursive: true, force: true });
				// Where the cache model puts each entry: the ToolInstaller double's layout, as `cacheModel` asks it.
				const locate = ToolInstaller.makeTest({}, { cached: [], arch: options.arch, root: options.root });
				for (const entry of options.cached ?? []) {
					yield* write(locate.cachePath(entry.name, entry.version), entry.files);
				}
				const shims = (host: RunnerHost, installed: CachedPackageManager): Effect.Effect<void> =>
					Effect.forEach(
						installed.binDir === installed.directory ? [] : Object.entries(installed.bins),
						([name, target]) =>
							Effect.forEach(shimFiles(host, name, target), ([shim, body]) =>
								Effect.gen(function* () {
									const file = path.join(installed.binDir, shim);
									if ((yield* typeAt(fs, file)) === "File") {
										return;
									}
									yield* fs.makeDirectory(installed.binDir, { recursive: true });
									yield* fs.writeFileString(file, body, { mode: 0o755 });
								}),
							),
						{ discard: true },
					).pipe(Effect.orDie);
				// An install or an eviction that cannot touch the disk is the test's own setup failing, not an install: it dies.
				return testDouble(
					overrides,
					{ ...options, cached: options.cached ?? [] },
					{
						install: (directory, files) => Effect.orDie(Effect.andThen(erase(directory), write(directory, files))),
						erase: (directory) => Effect.orDie(erase(directory)),
						shims,
					},
				);
			}),
		);

	/**
	 * One line for a {@link (PackageManagerInstallerError:type)}, safe to log at
	 * `Debug`: no runner parser reads it as a workflow command, and it holds no
	 * credential a url in it carried.
	 *
	 * @remarks
	 * Total and pure. The line is the `reason` literal and the pin, then the
	 * `artifact` an integrity failure names, the `subject` and the `expected`
	 * and `actual` digests where the error has them. The subject is quoted as
	 * `CommandNeutralizer.quote` from `@effected/github-commands` quotes a
	 * name, so a line break, a `::`, a `##[` or an invisible character in it is
	 * spelled as an escape, and a url subject loses its userinfo, query and
	 * fragment first. The version and the digests are written as they are
	 * when they are plain tokens, and quoted otherwise.
	 *
	 * Never in it: the `cause`, which may hold a response body, a child's
	 * output or the underlying {@link ToolInstallerError} with an extraction
	 * tool's stderr. Read it from the error itself when you choose to.
	 *
	 * @example
	 * ```ts
	 * import { PackageManagerInstaller, PackageManagerInstallerError } from "@effected/github-actions";
	 *
	 * PackageManagerInstaller.show(
	 *   new PackageManagerInstallerError({ reason: "downloadFailed", name: "pnpm", version: "12.10.1", subject: "https://u:p@mirror.test/pnpm.tgz" }),
	 * );
	 * // => downloadFailed: pnpm@12.10.1 "https://mirror.test/pnpm.tgz"
	 * ```
	 */
	static readonly show = (error: PackageManagerInstallerError): string => safeLine(showError(error));
}
