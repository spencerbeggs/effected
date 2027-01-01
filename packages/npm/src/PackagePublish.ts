import * as LocalExec from "@effected/commands/LocalExec";
import * as OutputVeil from "@effected/commands/OutputVeil";
import * as Run from "@effected/commands/Run";
import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import * as SemVer from "@effected/semver/SemVer";
import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import { Digest } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Red from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { IntegrityHash } from "./IntegrityHash.js";
import { launch } from "./internal/launch.js";
import { classifyPublishAuth, publishFailureOutput } from "./internal/npmLog.js";
import { PNPM_PROVENANCE_FLOOR, PNPM_PROVENANCE_FLOOR_VERSION } from "./internal/pnpmFloor.js";
import { MAX_ARCHIVE_BYTES, gunzip, tarEntryText } from "./internal/tarEntry.js";
import { Attr } from "./internal/telemetry.js";
import { NpmExecutor } from "./NpmExecutor.js";
import { PublishError } from "./PublishError.js";
import type { PublishCredential } from "./RegistryCredential.js";
import { classifyRegistry } from "./RegistryKind.js";

/** npm prints its transparency-log URL on this notice line. */
const PROVENANCE_URL = /https:\/\/search\.sigstore\.dev\/\?logIndex=\d+/;

/** The two npmrc auth key names npm reads per registry. */
type AuthKeyName = "_authToken" | "_auth";

/**
 * The npmrc key name a credential kind is written under.
 *
 * @remarks
 * npm reads BOTH keys per registry, checking `_authToken` first and then
 * `_auth` (npm-registry-fetch's `hasAuth`), so the credential's own kind picks
 * the key and neither shadows the other. An exhaustive switch rather than a
 * `kind === "token"` ternary: a ternary sends every kind it does not name to
 * `_auth`, which is how a workload token would have been written as a basic
 * blob.
 */
const keyNameOf = (kind: PublishCredential["kind"]): AuthKeyName => {
	switch (kind) {
		case "token":
		case "workload":
			return "_authToken";
		case "basic":
			return "_auth";
	}
};

/** The secret a credential writes, under the same exhaustive switch as {@link keyNameOf}. */
const secretOf = (credential: PublishCredential): Red.Redacted<string> => {
	switch (credential.kind) {
		case "token":
		case "workload":
			return credential.token;
		case "basic":
			return credential.encoded;
	}
};

/**
 * The npm config key that carries a registry's auth.
 *
 * @remarks
 * npm "nerf-darts" the registry: scheme stripped, **trailing slash required**.
 * `//npm.pkg.github.com/:_authToken` matches; `//npm.pkg.github.com:_authToken`
 * never does, and the publish goes out unauthenticated with no diagnostic. A
 * registry path is preserved (`//host/artifactory/api/npm/repo/:_authToken`).
 */
const authKey = (registry: string, name: AuthKeyName): string => {
	const withoutScheme = registry.replace(/^https?:/, "");
	const withSlash = withoutScheme.endsWith("/") ? withoutScheme : `${withoutScheme}/`;
	return `${withSlash}:${name}`;
};

/**
 * Replaces the first line keyed `key` with `line`, and drops later duplicates
 * and every line keyed `stale`.
 *
 * @remarks
 * `stale` is the same registry's other-scheme key. npm checks `_authToken`
 * before `_auth`, so a token line left behind would silently win over a basic
 * credential just written, and a basic line left behind would outlive the
 * credential that replaced it. `replaced` is false when no line is keyed
 * `key`, so the caller appends to `text`, whose stale lines are already gone.
 * Lines split on `\n` only, so every untouched line (including a
 * trailing `\r`) survives byte for byte; a replaced line keeps its `\r`.
 */
const replaceKey = (
	text: string,
	key: string,
	stale: string,
	line: string,
): { readonly text: string; readonly replaced: boolean } => {
	const out: Array<string> = [];
	let replaced = false;
	for (const raw of text.split("\n")) {
		const eq = raw.indexOf("=");
		const name = eq === -1 ? undefined : raw.slice(0, eq).trim();
		if (name === key) {
			if (!replaced) out.push(raw.endsWith("\r") ? `${line}\r` : line);
			replaced = true;
		} else if (name !== stale) {
			out.push(raw);
		}
	}
	return { text: out.join("\n"), replaced };
};

/**
 * The environment a provenance publish runs under, so pnpm reads no config but the private npmrc.
 *
 * @remarks
 * Each setting pnpm 12.30.1 was observed to read from the environment that moves the publish to another config:
 * `userconfig` (the user npmrc, which replaces `~/.npmrc`), `npmrc_auth_file` (a second auth file) and
 * `workspace_dir` (the project root whose `.npmrc` it reads), in all four spellings pnpm reads (`npm_config_`,
 * `pnpm_config_`, and both upper case). Where two spellings are set, which wins differs per setting, so all four are
 * set to the same value. `XDG_CONFIG_HOME` is pointed at the temporary directory because pnpm's global `auth.ini`
 * lives under it (or under the platform's config directory when it is unset) and can name a scope registry.
 */
const isolatedConfigEnv = (dir: string, npmrc: string): Record<string, string> => {
	const env: Record<string, string> = { XDG_CONFIG_HOME: dir };
	const settings: ReadonlyArray<readonly [string, string]> = [
		["userconfig", npmrc],
		["npmrc_auth_file", npmrc],
		["workspace_dir", dir],
	];
	for (const [name, value] of settings) {
		for (const prefix of ["npm_config_", "pnpm_config_"]) {
			env[`${prefix}${name}`] = value;
			env[`${prefix}${name}`.toUpperCase()] = value;
		}
	}
	return env;
};

/** The publish-relevant slice of a tarball's `package.json`. */
const ManifestPublishConfig = Schema.fromJsonString(
	Schema.Struct({ publishConfig: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)) }),
);

const decodeManifestPublishConfig = Schema.decodeUnknownEffect(ManifestPublishConfig);

/**
 * The first `publishConfig` key that names a registry: `registry` itself, or any `@scope:registry`.
 *
 * @remarks
 * pnpm 12.30.1 publishes to either over `--registry`, so a provenance publish that passed one would land on a
 * registry the caller never named. Described with the value only when it is a URL, through `HttpRedaction.url`.
 */
const registryOverrideOf = (publishConfig: Readonly<Record<string, unknown>> | undefined): string | undefined => {
	if (publishConfig === undefined) return undefined;
	const key = Object.keys(publishConfig).find((name) => name === "registry" || name.endsWith(":registry"));
	if (key === undefined) return undefined;
	const value = publishConfig[key];
	return typeof value === "string" && URL.canParse(value)
		? `publishConfig["${key}"] = ${HttpRedaction.url(value)}`
		: `publishConfig["${key}"]`;
};

/** The version `pnpm --version` printed: its last non-empty line. */
const printedVersion = (stdout: string): string =>
	stdout
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "")
		.at(-1) ?? "";

/** What `npm pack --json` reports for one tarball. */
const PackJsonEntry = Schema.Struct({
	name: Schema.String,
	version: Schema.String,
	filename: Schema.String,
	integrity: Schema.optionalKey(Schema.String),
	size: Schema.optionalKey(Schema.Number),
	unpackedSize: Schema.optionalKey(Schema.Number),
	entryCount: Schema.optionalKey(Schema.Number),
});

/**
 * What `npm pack --json` prints, on both supported majors: npm 11 emits an
 * array of entries, one per packed package; npm 12 emits an object keyed by
 * package name — the 12.0.0 breaking change that made `pack` and `publish`
 * share one `--json` shape (`lib/commands/pack.js` hands `logTar` the
 * tarball's `name` as the key, where 11 handed it the array index). A
 * single-package pack is one entry either way.
 */
const PackJson = Schema.Union([Schema.Array(PackJsonEntry), Schema.Record(Schema.String, PackJsonEntry)]);

const decodePackJson = Schema.decodeUnknownEffect(Schema.fromJsonString(PackJson));

/**
 * A packed tarball and the two digests that describe it.
 *
 * @public
 */
export class PackedTarball extends Schema.Class<PackedTarball>("PackedTarball")({
	/** Absolute path to the tarball on disk. */
	tarballPath: Schema.String,
	/** Package name, as npm reported it. */
	name: Schema.String,
	/** Package version, as npm reported it. */
	version: Schema.String,
	/**
	 * npm's own integrity for the tarball (`sha512-<base64>`) — the value the
	 * registry stores as `dist.integrity`, so it compares directly against
	 * `NpmRegistry.version(...)`'s `integrity`.
	 */
	integrity: Schema.optionalKey(IntegrityHash),
	/**
	 * SHA-256 of the tarball bytes, lowercase hex, no prefix.
	 *
	 * @remarks
	 * **Not interchangeable with {@link PackedTarball.integrity}**: different
	 * algorithm, different encoding. This is the digest format the GitHub
	 * attestation APIs accept as a subject; comparing the two silently fails.
	 */
	sha256Hex: Schema.String,
	/** Tarball size in bytes. */
	packedSize: Schema.optionalKey(Schema.Number),
	/** Unpacked size in bytes. */
	unpackedSize: Schema.optionalKey(Schema.Number),
	/** Number of files in the tarball. */
	fileCount: Schema.optionalKey(Schema.Number),
}) {}

/**
 * Which credential a successful publish authenticated with.
 *
 * @remarks
 * `"oidc-exchange"` — npm exchanged a CI identity token for a short-lived
 * publish token (trusted publishing), which takes precedence over any token
 * in the npmrc. `"configured-credential"` — npm used whatever the npmrc holds
 * for the registry (a token, a basic `_auth` blob, or a workload credential
 * written by `setupAuth`). `"unknown"` — npm's output carried no evidence
 * either way; it is an honest answer, never a default for a guess. See
 * {@link PublishOutcome.auth} for the evidence each value rests on.
 *
 * @public
 */
export type PublishAuthPath = "oidc-exchange" | "configured-credential" | "unknown";

/**
 * What one publish produced.
 *
 * @public
 */
export interface PublishOutcome {
	/**
	 * npm's Sigstore transparency-log URL, when it published provenance.
	 * Absent for GitHub Packages, custom registries, and provenance-off runs.
	 */
	readonly provenanceUrl?: string | undefined;
	/**
	 * Which credential the publish authenticated with, read from npm's own log
	 * lines on positive evidence only.
	 *
	 * @remarks
	 * npm reports its auth path only below its default log level, so every
	 * publish runs at `--loglevel=silly` and the outcome is read from stderr:
	 *
	 * - `verbose oidc Successfully retrieved and set token` is
	 *   `"oidc-exchange"`. It wins over every other marker, because npm logs
	 *   `Failed to set provenance …` only after a successful exchange.
	 * - A publish with `tokenAuth: true` is `"configured-credential"`: every
	 *   identity-token source was blanked, so no exchange could happen.
	 * - `verbose oidc Failed …` / `Failure …` or `silly oidc Skipped …` is
	 *   `"configured-credential"`: a failed or skipped exchange leaves the
	 *   npmrc credential in place, and the publish succeeded, so npm had one.
	 * - Anything else is `"unknown"`.
	 *
	 * `"unknown"` is what a run reports when npm printed no marker: a run
	 * outside CI (npm attempts no exchange there and says nothing); an npm
	 * without trusted-publishing support, which includes the runner's bundled
	 * npm used through {@link NpmExecutor.ambient}; a `--loglevel` in the
	 * executor's `extraArgs`, which comes later on the command line and wins;
	 * and an npm `heading` configured empty or containing a space, which no
	 * longer matches the `<heading> <level>` line shape.
	 *
	 * Required rather than optional on purpose: every run can answer at least
	 * `"unknown"`, so an optional field would only let a test double say
	 * nothing where production says something.
	 */
	readonly auth: PublishAuthPath;
}

/**
 * What a dry run reported.
 *
 * @remarks
 * `ok: false` is a **result**, not an error: "this package cannot pack" is a
 * valid answer to "would this publish?". The error channel is reserved for a
 * structural failure — npm could not be spawned, or its output was unreadable.
 * `npm pack --dry-run` never contacts a registry, so `ok: true` means the
 * package packs, **not** that a registry would accept it.
 *
 * @public
 */
export interface DryRunOutcome {
	/** Whether the package packs. `false` is an answer, not a failure. */
	readonly ok: boolean;
	/** Tarball size in bytes, when npm reported it. */
	readonly packedSize?: number | undefined;
	/** Unpacked size in bytes, when npm reported it. */
	readonly unpackedSize?: number | undefined;
	/** Number of files the tarball would contain, when npm reported it. */
	readonly fileCount?: number | undefined;
	/** npm's output, for diagnostics. */
	readonly output: string;
}

/**
 * Options shared by the packing operations.
 *
 * @public
 */
export interface PackOptions {
	/** Which npm runs the command. Defaults to {@link NpmExecutor.ambient}. */
	readonly executor?: NpmExecutor | undefined;
}

/**
 * Options for uploading a tarball.
 *
 * @public
 */
export interface PublishOptions extends PackOptions {
	/** The registry to publish to. Required — a defaulted registry is how packages land in the wrong place. */
	readonly registry: string;
	/** dist-tag to apply. */
	readonly tag?: string | undefined;
	/** Access level for a scoped package. */
	readonly access?: "public" | "restricted" | undefined;
	/** Request npm's native provenance. */
	readonly provenance?: boolean | undefined;
	/**
	 * Publish with the npmrc credential by stopping npm's OIDC exchange.
	 *
	 * @remarks
	 * npm attempts the trusted-publishing exchange whenever an identity token
	 * is reachable — `NPM_ID_TOKEN`, or the Actions token service named by
	 * `ACTIONS_ID_TOKEN_REQUEST_URL` / `ACTIONS_ID_TOKEN_REQUEST_TOKEN` — and an
	 * exchanged token takes precedence over a configured `_authToken`. A failed
	 * exchange falls back silently to the configured credential. So this
	 * option's job is to stop an exchange from **replacing** the configured
	 * credential: it blanks all three variables for the publish, and the
	 * outcome reports `auth: "configured-credential"`. Use it for a registry
	 * that should see the npmrc credential (GitHub Packages, a workload
	 * credential written by `setupAuth`) and as the bootstrap path for a
	 * package with no trusted publisher configured yet.
	 *
	 * **It also drops `--provenance`.** npm's provenance on GitHub Actions
	 * needs the same token service this option blanks, and npm fails the
	 * publish outright without it; so, as for a non-npm registry, the publish
	 * goes out without provenance rather than failing.
	 */
	readonly tokenAuth?: boolean | undefined;
}

/**
 * Options for {@link PackagePublishShape.publishWithProvenance}.
 *
 * @public
 */
export interface ProvenancePublishOptions {
	/** The registry to publish to. Required: a defaulted registry is how packages land in the wrong place. */
	readonly registry: string;
	/**
	 * The credential the publish authenticates with, written to a private npmrc under the same key
	 * {@link PackagePublishShape.setupAuth} writes, never to argv.
	 */
	readonly credential: PublishCredential;
	/** dist-tag to apply. */
	readonly tag?: string | undefined;
	/** Access level for a scoped package. */
	readonly access?: "public" | "restricted" | undefined;
	/**
	 * The pnpm package spec to fetch and run (`"pnpm@12.30.1"`), through the project's launcher as
	 * {@link NpmExecutor.dlx} does for npm. Absent runs the `pnpm` on `PATH`. A spec with no launcher fails
	 * `PublishError` kind `"executor"` rather than running the `pnpm` on `PATH`.
	 */
	readonly pnpmSpec?: string | undefined;
}

/**
 * What {@link PackagePublishShape.publishWithProvenance} produced.
 *
 * @public
 */
export interface ProvenancePublishOutcome {
	/** The version of the pnpm that published, as `pnpm --version` printed it. */
	readonly pnpmVersion: string;
	/** A Sigstore transparency-log URL, when pnpm printed one. */
	readonly provenanceUrl?: string | undefined;
}

/**
 * The {@link PackagePublish} service shape.
 *
 * @public
 */
export interface PackagePublishShape {
	/**
	 * Write a registry credential into an npmrc.
	 *
	 * @remarks
	 * Takes a {@link PublishCredential}: a token, a basic blob, or the
	 * publish-only workload credential (written under `_authToken`, like a
	 * token). The span is annotated with the credential's kind and, for a
	 * workload credential, its audience — never its value.
	 *
	 * The token goes to the file, **never to argv** — redaction protects this
	 * kit's error messages, not the operating system's process table. Masking
	 * the token in a CI log is the **caller's** job; this package takes a
	 * `Redacted` and has no opinion about log output.
	 *
	 * Every call upserts, because npm reads the **first** line with a matching
	 * key: a second line for the same registry, appended below the first, would
	 * be silently shadowed, and a re-minted short-lived credential would never
	 * take effect. So the first existing line whose key (the text before the
	 * first `=`, trimmed) equals the key this call writes is replaced in place,
	 * any later lines with that key are removed, and every other line is left
	 * byte for byte in its original order. The same registry's other-scheme key
	 * (`_auth` when writing a token, `_authToken` when writing a basic
	 * credential) is removed too, because npm checks `_authToken` first and a
	 * leftover would shadow or outlive the credential just written. With no
	 * matching line, the new one is appended. The
	 * registry path is part of the key, and a missing trailing slash on
	 * `registry` is added, so `https://host/npm` and `https://host/npm/` write
	 * the same key. A missing file
	 * (`NotFound`) starts empty; any other read failure — an unreadable file, a
	 * directory at the path — fails `PublishError` with kind `"auth"` and leaves
	 * the file untouched, rather than overwriting config it could not read. A file
	 * that starts with a UTF-8 byte order mark keeps it.
	 */
	readonly setupAuth: (options: {
		readonly registry: string;
		readonly credential: PublishCredential;
		readonly npmrcPath: string;
	}) => Effect.Effect<void, PublishError>;
	/** `npm pack --json` — writes the tarball and reports both digests. */
	readonly pack: (packageDir: string, options?: PackOptions) => Effect.Effect<PackedTarball, PublishError>;
	/**
	 * `npm publish <tarball>` — uploads bytes packed earlier, never re-packs.
	 *
	 * @remarks
	 * Runs npm at `--loglevel=silly` so the outcome can report
	 * {@link PublishOutcome.auth}. That flag overrides any `loglevel` in an
	 * npmrc or the environment; only a `--loglevel` in the executor's
	 * `extraArgs` comes later on the command line and wins (the outcome then
	 * reports `"unknown"`). A failure's `PublishError.output` drops the extra
	 * `verbose`/`silly`/`http`/`info`/`timing` lines and repeated notices, so it
	 * carries what npm prints at its default level.
	 */
	readonly publishTarball: (
		tarballPath: string,
		options: PublishOptions,
	) => Effect.Effect<PublishOutcome, PublishError>;
	/** `npm pack --dry-run --json` — packability and sizing only. */
	readonly dryRun: (packageDir: string, options?: PackOptions) => Effect.Effect<DryRunOutcome, PublishError>;
	/**
	 * `pnpm publish <tarball> --provenance` to any registry, isolated from every config but one private npmrc.
	 *
	 * @remarks
	 * For a registry other than npmjs, where {@link PackagePublishShape.publishTarball} drops npm's `--provenance`.
	 * In order:
	 *
	 * 1. Reads `package/package.json` out of the tarball (`"manifest"` when it cannot), and refuses, before running
	 *    anything, a `publishConfig` holding `registry` or any key ending `:registry` (`"registry-override"`): pnpm
	 *    publishes to such a registry in place of `--registry`.
	 * 2. Makes an empty temporary directory holding a `pnpm-workspace.yaml` and an npmrc with exactly one line, this
	 *    registry's credential under the key `setupAuth` writes. The directory is removed when the publish ends,
	 *    fails or is interrupted.
	 * 3. Runs `pnpm --version` there, under the same environment the publish gets, so it is the pnpm that will
	 *    publish. Older than {@link PackagePublish.provenancePnpmFloor}, or unreadable, fails `"pnpm-version"` and
	 *    nothing is published.
	 * 4. Runs the publish there, once: no retry, and never a publish without `--provenance`. The command is
	 *    `pnpm publish <tarball> --provenance --registry <registry> [--tag <tag>] [--access <access>] --no-git-checks`.
	 *
	 * pnpm reads registry settings from more places than the command line, and a scope registry in any of them
	 * wins over `--registry`. The publish shuts each out:
	 *
	 * - The user npmrc (`~/.npmrc`): `userconfig` is pointed at the private npmrc.
	 * - A second auth file: `npmrc_auth_file` is pointed at the private npmrc too.
	 * - pnpm's global `auth.ini`, under `XDG_CONFIG_HOME` or the platform's config directory: `XDG_CONFIG_HOME` is
	 *   pointed at the temporary directory.
	 * - A project `.npmrc`: pnpm reads the one beside the nearest `package.json` or `pnpm-workspace.yaml` above its
	 *   working directory, or at `workspace_dir`. The publish runs in the temporary directory, whose own
	 *   `pnpm-workspace.yaml` stops that search, and `workspace_dir` is pointed there.
	 *
	 * Each of the three settings is set in all four spellings pnpm reads from the environment (`npm_config_`,
	 * `pnpm_config_` and both upper case). Through a launcher, the outer pnpm runs under the same environment, so it
	 * fetches the pinned pnpm with no config but the private npmrc as well. `HOME` is not changed, so the launcher
	 * keeps its store and cache. `NPM_ID_TOKEN`, `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN`
	 * are inherited as they are: provenance on GitHub Actions needs the token service. With them set, pnpm first
	 * tries a token exchange with the registry; an exchange the registry refuses leaves the npmrc credential in
	 * place, while a token service that cannot be reached fails the publish.
	 *
	 * The credential's literal value is redacted from what pnpm printed, so it reaches no `PublishError.output`; the
	 * span records the registry, through `HttpRedaction.url`, and the credential's kind, never its value, the
	 * tarball path or what pnpm printed.
	 */
	readonly publishWithProvenance: (
		tarballPath: string,
		options: ProvenancePublishOptions,
	) => Effect.Effect<ProvenancePublishOutcome, PublishError>;
}

/**
 * The `PublishError` a `pack`, `publishTarball`, `dryRun` or `publishWithProvenance` span ends with in place of
 * `error`: the same kind, subject, registry and exit code, without what npm or pnpm printed. `output` goes, and a command error cause becomes its output-free
 * stand-in. The caller still receives the whole error, and a span's success value is withheld the same way (see
 * `OutputVeil`). A command error that reaches the span on its own (a finalizer of the spawn died, so core elected it to
 * a defect and no `PublishError` was built around it) becomes its output-free stand-in too.
 */
const veiled = OutputVeil.veil((error) => {
	if (!(error instanceof PublishError)) return OutputVeil.commandStandIn(error);
	const cause = error.cause === undefined ? undefined : OutputVeil.commandStandIn(error.cause);
	if (error.output === undefined && cause === error.cause) return error;
	return new PublishError({
		kind: error.kind,
		...(error.tool === undefined ? {} : { tool: error.tool }),
		...(error.subject === undefined ? {} : { subject: error.subject }),
		...(error.registry === undefined ? {} : { registry: error.registry }),
		...(error.exitCode === undefined ? {} : { exitCode: error.exitCode }),
		...(cause === undefined ? {} : { cause }),
	});
});

/** Builds the service over already-resolved platform services. */
const make = Effect.fnUntraced(function* () {
	const fs = yield* FileSystem.FileSystem;
	const digester = yield* Digest.Digest;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const local = yield* LocalExec.LocalExec;

	/**
	 * Discharges the two services the command path needs, once, here.
	 *
	 * @remarks
	 * `Run.collect` requires `ChildProcessSpawner` and `NpmExecutor.command`
	 * requires `LocalExec`. Resolving both at construction is what keeps every
	 * method's `R` at `never` — the `@effected/git` shape — so a consumer wires
	 * this service once and its methods compose anywhere.
	 */
	const discharge = <A, E>(
		effect: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner | LocalExec.LocalExec>,
	): Effect.Effect<A, E> =>
		effect.pipe(
			Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
			Effect.provideService(LocalExec.LocalExec, local),
		);

	/** Runs an npm invocation, mapping a command failure onto `kind`. */
	const npm = (
		args: ReadonlyArray<string>,
		options: {
			readonly executor: NpmExecutor;
			readonly cwd?: string | undefined;
			readonly env?: Record<string, string> | undefined;
			readonly kind: "pack" | "publish";
			readonly subject: string;
			readonly registry?: string | undefined;
		},
	) =>
		discharge(
			options.executor.command(args).pipe(
				Effect.map((command) => {
					const withCwd = options.cwd === undefined ? command : ChildProcess.setCwd(command, options.cwd);
					// Run.extendEnv, not core setEnv: a bare setEnv spawns npm with ONLY the
					// caller's vars — no PATH, so the executable itself fails to resolve.
					return options.env === undefined ? withCwd : Run.extendEnv(withCwd, options.env);
				}),
				Effect.flatMap((command) => Run.collect(command)),
				Effect.catch((cause) =>
					Effect.fail(
						new PublishError({
							kind: options.kind,
							subject: options.subject,
							...(options.registry === undefined ? {} : { registry: HttpRedaction.url(options.registry) }),
							cause,
						}),
					),
				),
			),
		);

	// One decode, JSON text to entries: the union covers npm 11's array and
	// npm 12's name-keyed object, and either failure is `output`.
	const parsePackJson = (stdout: string, subject: string) =>
		decodePackJson(stdout).pipe(
			Effect.mapError((cause) => new PublishError({ kind: "output", subject, cause })),
			Effect.flatMap((decoded) => {
				// Annotated on purpose: `Array.isArray`'s `arg is any[]` cannot narrow
				// the union's `ReadonlyArray` member, so the true branch degrades to
				// `any[]` and would turn every field read off the entry into an
				// unchecked `any`.
				const entries: ReadonlyArray<typeof PackJsonEntry.Type> = Array.isArray(decoded)
					? decoded
					: Object.values(decoded);
				const entry = entries[0];
				return entry === undefined
					? Effect.fail(new PublishError({ kind: "output", subject, output: stdout }))
					: Effect.succeed(entry);
			}),
		);

	const setupAuth = Effect.fn("effected.npm.PackagePublish.setupAuth")(function* (options: {
		readonly registry: string;
		readonly credential: PublishCredential;
		readonly npmrcPath: string;
	}) {
		yield* Effect.annotateCurrentSpan({
			[Attr.registry]: HttpRedaction.url(options.registry),
			// The KIND (and a workload's audience) is safe to annotate and worth
			// annotating; the value is not.
			[Attr.credentialKind]: options.credential.kind,
		});
		if (options.credential.kind === "workload") {
			yield* Effect.annotateCurrentSpan(Attr.audience, options.credential.audience);
		}
		const unreadable = (cause: unknown) =>
			new PublishError({
				kind: "auth",
				registry: HttpRedaction.url(options.registry),
				subject: options.npmrcPath,
				cause,
			});
		// Only an absent file is an empty npmrc. Any other read failure (permission
		// denied, a directory in the way) means a file exists that we cannot read;
		// treating it as empty would overwrite it and drop its prior config lines.
		// Bytes, not `readFileString`, which drops a byte order mark the write must keep.
		const bytes = yield* fs
			.readFile(options.npmrcPath)
			.pipe(
				Effect.catch((cause) =>
					cause.reason._tag === "NotFound" ? Effect.succeed(new Uint8Array()) : Effect.fail(unreadable(cause)),
				),
			);
		const existing = yield* Effect.try({
			try: () => ByteOrderMark.splitBytes(bytes),
			catch: unreadable,
		});
		const name = keyNameOf(options.credential.kind);
		const key = authKey(options.registry, name);
		const line = `${key}=${Red.value(secretOf(options.credential))}`;
		const upserted = replaceKey(
			existing.text,
			key,
			authKey(options.registry, name === "_authToken" ? "_auth" : "_authToken"),
			line,
		);
		const base = upserted.text;
		const separator = base === "" || base.endsWith("\n") ? "" : "\n";
		const next = upserted.replaced ? base : `${base}${separator}${line}\n`;
		yield* fs
			.writeFileString(options.npmrcPath, ByteOrderMark.restore(next, { bom: existing.bom }))
			.pipe(
				Effect.catch((cause) =>
					Effect.fail(new PublishError({ kind: "auth", registry: HttpRedaction.url(options.registry), cause })),
				),
			);
	}, SpanSeal.seal);

	const pack = OutputVeil.unveiled(
		Effect.fn("effected.npm.PackagePublish.pack")(function* (packageDir: string, options?: PackOptions) {
			const output = yield* npm(["pack", "--json"], {
				executor: options?.executor ?? NpmExecutor.ambient,
				cwd: packageDir,
				kind: "pack",
				subject: packageDir,
			});
			if (!output.succeeded) {
				return yield* Effect.fail(
					new PublishError({
						kind: "pack",
						subject: packageDir,
						exitCode: output.exitCode,
						output: output.stderr === "" ? output.stdout : output.stderr,
					}),
				);
			}
			const entry = yield* parsePackJson(output.stdout, packageDir);
			const tarballPath = `${packageDir}/${entry.filename}`;
			// The sha256 is computed from the tarball's own bytes, not from npm's
			// report: it is a different digest for a different consumer (attestation
			// subjects), and deriving it from the file is what makes it verifiable.
			const bytes = yield* fs
				.readFile(tarballPath)
				.pipe(Effect.catch((cause) => Effect.fail(new PublishError({ kind: "digest", subject: tarballPath, cause }))));
			const sha256Hex = yield* digester.digestHex(Digest.sha256, bytes);
			return PackedTarball.make({
				tarballPath,
				name: entry.name,
				version: entry.version,
				...integrityField(entry.integrity),
				sha256Hex,
				...(entry.size === undefined ? {} : { packedSize: entry.size }),
				...(entry.unpackedSize === undefined ? {} : { unpackedSize: entry.unpackedSize }),
				...(entry.entryCount === undefined ? {} : { fileCount: entry.entryCount }),
			});
		}, veiled),
	);

	const publishTarball = OutputVeil.unveiled(
		Effect.fn("effected.npm.PackagePublish.publishTarball")(function* (tarballPath: string, options: PublishOptions) {
			yield* Effect.annotateCurrentSpan({
				[Attr.registry]: HttpRedaction.url(options.registry),
			});
			const tokenAuth = options.tokenAuth === true;
			// Provenance is an npm-registry feature. Passing `--provenance` to GitHub
			// Packages or a custom registry fails the publish outright, so a caller
			// who asks for it against a non-npm target gets the publish without it
			// rather than a failed release: a release pipeline publishing to three
			// registries should not lose two of them to one flag. `tokenAuth` drops
			// it for the same reason: on GitHub Actions npm's provenance needs the
			// token service `tokenAuth` blanks, and fails the publish without it.
			const provenance = options.provenance === true && !tokenAuth && classifyRegistry(options.registry) === "npm";
			const args = [
				"publish",
				tarballPath,
				"--registry",
				options.registry,
				...(options.tag === undefined ? [] : ["--tag", options.tag]),
				...(options.access === undefined ? [] : ["--access", options.access]),
				...(provenance ? ["--provenance"] : []),
				// npm names its auth path only below the default level. Placed before the
				// executor's extraArgs, so a caller's own `--loglevel` comes later and wins.
				"--loglevel=silly",
			];
			const output = yield* npm(args, {
				executor: options.executor ?? NpmExecutor.ambient,
				kind: "publish",
				subject: tarballPath,
				registry: options.registry,
				// Blanking rather than deleting: `CommandOptions.env` is an overlay on
				// the inherited environment, so an empty value is how a variable is
				// suppressed without replacing the whole environment. `NPM_ID_TOKEN`
				// is npm's first identity-token source, read before the Actions token
				// service, so leaving it set would still let the exchange happen.
				...(tokenAuth
					? { env: { NPM_ID_TOKEN: "", ACTIONS_ID_TOKEN_REQUEST_URL: "", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "" } }
					: {}),
			});
			if (!output.succeeded) {
				return yield* Effect.fail(
					new PublishError({
						kind: "publish",
						subject: tarballPath,
						registry: HttpRedaction.url(options.registry),
						exitCode: output.exitCode,
						output: publishFailureOutput(output.stdout, output.stderr),
					}),
				);
			}
			const printed = `${output.stdout}\n${output.stderr}`;
			const provenanceUrl = PROVENANCE_URL.exec(printed)?.[0];
			return {
				...(provenanceUrl === undefined ? {} : { provenanceUrl }),
				auth: classifyPublishAuth(output.stderr, tokenAuth),
			} satisfies PublishOutcome;
		}, veiled),
	);

	const dryRun = OutputVeil.unveiled(
		Effect.fn("effected.npm.PackagePublish.dryRun")(function* (packageDir: string, options?: PackOptions) {
			const output = yield* npm(["pack", "--dry-run", "--json"], {
				executor: options?.executor ?? NpmExecutor.ambient,
				cwd: packageDir,
				kind: "pack",
				subject: packageDir,
			});
			if (!output.succeeded) {
				// A package that will not pack is an ANSWER, not a failure.
				return {
					ok: false,
					output: output.stderr === "" ? output.stdout : output.stderr,
				} satisfies DryRunOutcome;
			}
			const entry = yield* parsePackJson(output.stdout, packageDir);
			return {
				ok: true,
				output: output.stdout,
				...(entry.size === undefined ? {} : { packedSize: entry.size }),
				...(entry.unpackedSize === undefined ? {} : { unpackedSize: entry.unpackedSize }),
				...(entry.entryCount === undefined ? {} : { fileCount: entry.entryCount }),
			} satisfies DryRunOutcome;
		}, veiled),
	);

	const publishWithProvenance = OutputVeil.unveiled(
		Effect.fn("effected.npm.PackagePublish.publishWithProvenance")(function* (
			tarballPath: string,
			options: ProvenancePublishOptions,
		) {
			const registry = HttpRedaction.url(options.registry);
			yield* Effect.annotateCurrentSpan({
				[Attr.registry]: registry,
				[Attr.credentialKind]: options.credential.kind,
			});
			if (options.credential.kind === "workload") {
				yield* Effect.annotateCurrentSpan(Attr.audience, options.credential.audience);
			}
			const failure = (
				kind: PublishError["kind"],
				fields: { readonly exitCode?: number; readonly output?: string; readonly cause?: unknown } = {},
			) =>
				new PublishError({
					kind,
					tool: "pnpm",
					subject: tarballPath,
					...(kind === "manifest" ? {} : { registry }),
					...fields,
				});

			// Resolved before the working directory moves to the temporary one.
			const tarball = yield* fs
				.realPath(tarballPath)
				.pipe(Effect.catch((cause) => Effect.fail(failure("manifest", { cause }))));
			const bytes = yield* fs
				.readFile(tarball)
				.pipe(Effect.catch((cause) => Effect.fail(failure("manifest", { cause }))));
			const inflated = yield* Effect.promise((signal) => gunzip(bytes, MAX_ARCHIVE_BYTES, signal));
			const entry = Result.flatMap(inflated, (tar) => tarEntryText(tar, "package/package.json"));
			if (Result.isFailure(entry) || Option.isNone(entry.success)) return yield* Effect.fail(failure("manifest"));
			const manifest = yield* decodeManifestPublishConfig(entry.success.value).pipe(
				Effect.catch((cause) => Effect.fail(failure("manifest", { cause }))),
			);
			const override = registryOverrideOf(manifest.publishConfig);
			if (override !== undefined) return yield* Effect.fail(failure("registry-override", { output: override }));

			const secret = secretOf(options.credential);
			return yield* Effect.scoped(
				Effect.gen(function* () {
					const dir = yield* fs
						.makeTempDirectoryScoped({ prefix: "effected-provenance-" })
						.pipe(Effect.catch((cause) => Effect.fail(failure("auth", { cause }))));
					const npmrc = `${dir}/npmrc`;
					const key = authKey(options.registry, keyNameOf(options.credential.kind));
					yield* Effect.all([
						fs.writeFileString(`${dir}/pnpm-workspace.yaml`, "packages: []\n"),
						fs.writeFileString(npmrc, `${key}=${Red.value(secret)}\n`, { mode: 0o600 }),
					]).pipe(Effect.catch((cause) => Effect.fail(failure("auth", { cause }))));
					const env = isolatedConfigEnv(dir, npmrc);
					const pnpm = (args: ReadonlyArray<string>, kind: "pnpm-version" | "publish") =>
						discharge(
							launch("pnpm", options.pnpmSpec, args).pipe(
								// The shared launcher builds its errors with no tool, for npm's sake.
								Effect.mapError(
									(error) =>
										new PublishError({
											kind: error.kind,
											tool: "pnpm",
											subject: tarballPath,
											...(error.cause === undefined ? {} : { cause: error.cause }),
										}),
								),
								Effect.flatMap((command) =>
									Run.collect(Run.extendEnv(ChildProcess.setCwd(command, dir), env), { redact: [secret] }).pipe(
										Effect.catch((cause) => Effect.fail(failure(kind, { cause }))),
									),
								),
							),
						);

					const version = yield* pnpm(["--version"], "pnpm-version");
					const printed = printedVersion(version.stdout);
					if (!version.succeeded) {
						return yield* Effect.fail(
							failure("pnpm-version", {
								exitCode: version.exitCode,
								output: version.stderr === "" ? version.stdout : version.stderr,
							}),
						);
					}
					const parsed = SemVer.parseResult(printed);
					if (Result.isFailure(parsed) || parsed.success.lt(PNPM_PROVENANCE_FLOOR_VERSION)) {
						return yield* Effect.fail(failure("pnpm-version", { output: printed }));
					}

					const output = yield* pnpm(
						[
							"publish",
							tarball,
							"--provenance",
							"--registry",
							options.registry,
							...(options.tag === undefined ? [] : ["--tag", options.tag]),
							...(options.access === undefined ? [] : ["--access", options.access]),
							"--no-git-checks",
						],
						"publish",
					);
					if (!output.succeeded) {
						return yield* Effect.fail(
							failure("publish", {
								exitCode: output.exitCode,
								output: output.stderr === "" ? output.stdout : output.stderr,
							}),
						);
					}
					const provenanceUrl = PROVENANCE_URL.exec(`${output.stdout}\n${output.stderr}`)?.[0];
					return {
						pnpmVersion: printed,
						...(provenanceUrl === undefined ? {} : { provenanceUrl }),
					} satisfies ProvenancePublishOutcome;
				}),
			);
		}, veiled),
	);

	return { setupAuth, pack, publishTarball, dryRun, publishWithProvenance } satisfies PackagePublishShape;
});

/** The `integrity` field, present only when npm's value classifies. */
const integrityField = (raw: string | undefined): { integrity?: typeof IntegrityHash.Type } =>
	raw === undefined
		? {}
		: Option.match(Schema.decodeUnknownOption(IntegrityHash)(raw), {
				onNone: () => ({}),
				onSome: (integrity) => ({ integrity }),
			});

/**
 * One `setupAuth` call a {@link PackagePublish.recording} double observed.
 *
 * @remarks
 * The credential's kind and, for a workload credential, its audience — never
 * its value, so a recorded call is safe to print in a failing assertion.
 *
 * @public
 */
export interface RecordedSetupAuth {
	/** The registry the credential was written for. */
	readonly registry: string;
	/** The npmrc it was written to. */
	readonly npmrcPath: string;
	/** Which credential arm was written. */
	readonly kind: PublishCredential["kind"];
	/** The audience, for a workload credential; absent otherwise. */
	readonly audience?: string;
}

/**
 * One `publishWithProvenance` call a {@link PackagePublish.recording} double observed.
 *
 * @remarks
 * The credential's kind and, for a workload credential, its audience — never its value, so a recorded call is safe to
 * print in a failing assertion.
 *
 * @public
 */
export interface RecordedProvenancePublish {
	/** The tarball that was to be published. */
	readonly tarballPath: string;
	/** The registry it was to be published to. */
	readonly registry: string;
	/** The dist-tag, when one was given. */
	readonly tag?: string;
	/** The access level, when one was given. */
	readonly access?: "public" | "restricted";
	/** The pnpm spec, when one was given. */
	readonly pnpmSpec?: string;
	/** Which credential arm it authenticates with. */
	readonly kind: PublishCredential["kind"];
	/** The audience, for a workload credential; absent otherwise. */
	readonly audience?: string;
}

/**
 * What {@link PackagePublish.recording} returns: the layer to provide and the
 * calls it observed.
 *
 * @public
 */
export interface RecordingPackagePublish {
	/** The double. */
	readonly layer: Layer.Layer<PackagePublish>;
	/** A snapshot of the `setupAuth` calls so far, in order. */
	readonly setupAuthCalls: () => ReadonlyArray<RecordedSetupAuth>;
	/** A snapshot of the `publishWithProvenance` calls so far, in order, recorded whether or not the call succeeded. */
	readonly provenancePublishCalls: () => ReadonlyArray<RecordedProvenancePublish>;
}

/** The default for an unstubbed {@link PackagePublish.makeTest} member. */
const notStubbed = (method: string) => () =>
	Effect.die(
		new Error(
			`PackagePublish.makeTest: ${method}() was called but not stubbed — no honest default exists for a test double; pass a \`${method}\` override.`,
		),
	);

/**
 * Packs, dry-runs and publishes npm tarballs, and writes registry auth into an
 * npmrc, by running `npm` through `@effected/commands`, or `pnpm` for a
 * provenance publish to a registry other than npmjs.
 *
 * @remarks
 * Every invocation goes through `Run`, so a non-zero npm exit arrives as a
 * typed {@link PublishError} and npm's `--json` output is schema-decoded rather
 * than cast. The service deliberately does **not** own: log masking (the
 * caller's job, so no Actions edge lives in a publish library), the npmrc
 * location (caller-supplied — resolving `~` needs `node:os`), or a fused
 * probe-then-publish (probe with `NpmRegistry`, then call `publishTarball`
 * against an explicit registry).
 *
 * Every method's `R` is `never`: the live layer resolves its platform services
 * once at construction.
 *
 * @example
 * ```ts
 * import { PackagePublish } from "@effected/npm";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const publish = yield* PackagePublish;
 *   const packed = yield* publish.pack("./packages/my-lib");
 *   return yield* publish.publishTarball(packed.tarballPath, {
 *     registry: "https://registry.npmjs.org",
 *     provenance: true,
 *   });
 * });
 * ```
 *
 * @public
 */
export class PackagePublish extends Context.Service<PackagePublish, PackagePublishShape>()(
	"@effected/npm/PackagePublish",
) {
	/**
	 * The live service. Requires `FileSystem`, `Digest.Digest`, `ChildProcessSpawner`
	 * and `LocalExec` (from `@effected/commands`), resolved once at construction.
	 * `Digest.Digest` comes from `effect/crypto`: provide `Digest.layerWebCrypto`
	 * or a platform family layer such as `NodeCrypto.layerDigest`
	 * (`NodeServices.layer` does not include it).
	 */
	static readonly layer: Layer.Layer<
		PackagePublish,
		never,
		FileSystem.FileSystem | Digest.Digest | ChildProcessSpawner.ChildProcessSpawner | LocalExec.LocalExec
	> = Layer.effect(this, make());

	/**
	 * The oldest pnpm {@link PackagePublishShape.publishWithProvenance} publishes with: the only version its config
	 * isolation was tested against. An older pnpm fails `PublishError` kind `"pnpm-version"` before anything is
	 * published.
	 */
	static readonly provenancePnpmFloor: string = PNPM_PROVENANCE_FLOOR;

	/**
	 * An in-memory double: stub only what the test exercises; every other member
	 * **dies** with a defect naming itself.
	 */
	static readonly makeTest = (overrides: Partial<PackagePublishShape> = {}): PackagePublishShape => ({
		setupAuth: notStubbed("setupAuth"),
		pack: notStubbed("pack"),
		publishTarball: notStubbed("publishTarball"),
		dryRun: notStubbed("dryRun"),
		publishWithProvenance: notStubbed("publishWithProvenance"),
		...overrides,
	});

	/**
	 * {@link PackagePublish.makeTest} behind `Layer.succeed`.
	 *
	 * @remarks
	 * A parameterized layer factory mints a fresh reference per call and layers
	 * memoize by reference — bind the result to a `const`.
	 */
	static readonly layerTest = (overrides: Partial<PackagePublishShape> = {}): Layer.Layer<PackagePublish> =>
		Layer.succeed(PackagePublish, PackagePublish.makeTest(overrides));

	/**
	 * A recording double: `setupAuth` succeeds and records each call's
	 * registry, npmrc path, credential kind and (for a workload credential)
	 * audience; `publishWithProvenance` records each call's tarball, registry,
	 * tag, access, pnpm spec, credential kind and audience, then behaves as in
	 * {@link PackagePublish.makeTest}; every other member behaves as in
	 * {@link PackagePublish.makeTest} — overridden, or dying with a defect naming
	 * itself.
	 *
	 * @remarks
	 * A sibling of `layerTest` rather than a recording `layerTest`, because
	 * `layerTest` is override-and-die everywhere in the kit. Each call returns a
	 * fresh journal and a fresh layer — bind the result to a `const` and provide
	 * its `layer` once, or two journals each see half the calls.
	 *
	 * @example
	 * ```ts
	 * import { PackagePublish } from "@effected/npm";
	 * import { Effect, Redacted } from "effect";
	 *
	 * const recorder = PackagePublish.recording();
	 * const program = Effect.gen(function* () {
	 *   const publish = yield* PackagePublish;
	 *   yield* publish.setupAuth({
	 *     registry: "https://registry.npmjs.org",
	 *     credential: { kind: "token", token: Redacted.make("t") },
	 *     npmrcPath: "/home/runner/.npmrc",
	 *   });
	 *   return recorder.setupAuthCalls();
	 * });
	 * Effect.runPromise(Effect.provide(program, recorder.layer)).then(console.log);
	 * // => [{ registry: "https://registry.npmjs.org", npmrcPath: "/home/runner/.npmrc", kind: "token" }]
	 * ```
	 */
	static readonly recording = (
		overrides: Partial<Omit<PackagePublishShape, "setupAuth">> = {},
	): RecordingPackagePublish => {
		const calls: Array<RecordedSetupAuth> = [];
		const provenanceCalls: Array<RecordedProvenancePublish> = [];
		const publishWithProvenance = overrides.publishWithProvenance ?? notStubbed("publishWithProvenance");
		const layer = Layer.succeed(
			PackagePublish,
			PackagePublish.makeTest({
				...overrides,
				publishWithProvenance: (tarballPath, options) =>
					Effect.suspend(() => {
						provenanceCalls.push({
							tarballPath,
							registry: options.registry,
							...(options.tag === undefined ? {} : { tag: options.tag }),
							...(options.access === undefined ? {} : { access: options.access }),
							...(options.pnpmSpec === undefined ? {} : { pnpmSpec: options.pnpmSpec }),
							kind: options.credential.kind,
							...(options.credential.kind === "workload" ? { audience: options.credential.audience } : {}),
						});
						return publishWithProvenance(tarballPath, options);
					}),
				setupAuth: (options) =>
					Effect.sync(() => {
						calls.push({
							registry: options.registry,
							npmrcPath: options.npmrcPath,
							kind: options.credential.kind,
							...(options.credential.kind === "workload" ? { audience: options.credential.audience } : {}),
						});
					}),
			}),
		);
		return { layer, setupAuthCalls: () => calls.slice(), provenancePublishCalls: () => provenanceCalls.slice() };
	};
}
