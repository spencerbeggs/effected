// Which package manager drives this workspace, and how we work that out.
//
// `PackageManagerName` is structurally identical to `@effected/lockfiles`'
// `LockfileFormat` and assigns freely to it — which is exactly what
// `LockfileReader` relies on. They are kept as separate names because they are
// separate concepts (which PM runs the repo vs. which lockfile grammar to
// parse), and because `@effected/package-json` already exports a
// `PackageManager` class for the corepack `pnpm@10.33.0` field.

import { PackageJsonFormat } from "@effected/package-json";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { PackageManagerVerdict } from "./internal/packageManagerDecision.js";
import { MARKER_FILES, decidePackageManager } from "./internal/packageManagerDecision.js";
import { WorkspaceManifestError } from "./WorkspacePackage.js";

/**
 * The package managers this package acts on: npm, pnpm and bun.
 *
 * @remarks
 * A repository run by any other manager still discovers — its members come
 * from `package.json#workspaces` — but detection reports it as an
 * `UnsupportedPackageManagerError` rather than naming one of these.
 *
 * @public
 */
export const PackageManagerName = Schema.Literals(["npm", "pnpm", "bun"]);

/**
 * The decoded type of {@link (PackageManagerName:variable)}: `"npm" | "pnpm" | "bun"`.
 *
 * @public
 */
export type PackageManagerName = typeof PackageManagerName.Type;

/**
 * The markers {@link PackageManagerDetector} probes, in the priority order it
 * probes them.
 *
 * @remarks
 * One vocabulary serves both halves of the detection contract: the failure path
 * reports every member as `PackageManagerDetectionError.checked`, and the
 * success path reports the one that fired as
 * `DetectedPackageManager.evidence`. A closed literal union rather than
 * free text, so a consumer logging *why* a workspace was classified asserts
 * against the kit's vocabulary instead of re-deriving the probe with its own
 * filesystem reads.
 *
 * The `package.json#…` spellings name manifest *fields*; the rest are marker
 * files at the workspace root.
 *
 * @public
 */
export const PackageManagerEvidence = Schema.Literals([
	// The workspace tier: which manager runs this WORKSPACE.
	"pnpm-workspace.yaml",
	"bun.lock",
	"bun.lockb",
	"package.json#workspaces",
	// The standalone tier: which manager runs this single-package repo.
	"pnpm-lock.yaml",
	"package-lock.json",
	// The declaration tier: which manager is MEANT to run, before any install.
	// devEngines first: it is authoritative for the name (`declaredName`
	// believes it over the top-level field), so the union order IS the decision
	// precedence — the same rule that orders every other member.
	"package.json#devEngines.packageManager",
	"package.json#packageManager",
]);

/**
 * The decoded type of {@link (PackageManagerEvidence:variable)}: the marker
 * that decided a detection.
 *
 * @public
 */
export type PackageManagerEvidence = typeof PackageManagerEvidence.Type;

/**
 * The outcome of package-manager detection at a workspace root.
 *
 * @remarks
 * `version` is `Option.none()` unless a manifest field naming the *same* manager
 * that was detected also carries a version — a `packageManager: "bun@1.2.0"` in
 * a pnpm workspace tells us nothing about pnpm's version, so it is not reported
 * as one. The two fields consulted are the corepack top-level `packageManager` and
 * `devEngines.packageManager`; see {@link PackageManagerDetector} for the
 * precedence between them.
 *
 * `evidence` is the rung of the priority order that decided the **name** — the
 * verdict's provenance, in the same vocabulary the failure path reports as
 * `PackageManagerDetectionError.checked`. For the bun rung the lockfile is the
 * recorded signal even though the rung is a conjunction (the
 * lockfile *plus* a manifest field naming the manager): the manifest field alone
 * would have resolved in the declaration tier, so the lockfile is what this rung
 * added. The version's provenance is deliberately not carried — it follows the
 * two-field precedence above, which is a rule, not a probe.
 *
 * @public
 */
export class DetectedPackageManager extends Schema.Class<DetectedPackageManager>("DetectedPackageManager")({
	/** The detected manager. */
	name: PackageManagerName,
	/** Its version, when a manifest field agrees on the manager and carries one. */
	version: Schema.Option(Schema.String),
	/** The JavaScript runtime the manager implies. */
	runtime: Schema.Literals(["node", "bun"]),
	/** The rung of the priority order that decided the name. */
	evidence: PackageManagerEvidence,
}) {}

/**
 * Raised when a directory carries no lockfile and no workspace configuration,
 * so no package manager can be attributed to it.
 *
 * @public
 */
export class PackageManagerDetectionError extends Schema.TaggedError<PackageManagerDetectionError>()(
	"PackageManagerDetectionError",
	{
		/** The workspace root that was probed. */
		root: Schema.String,
		/** The marker files probed, in the order they were probed. */
		checked: Schema.Array(Schema.String),
	},
) {
	/** Renders the root and probed markers into a one-line message. */
	override get message(): string {
		return `No package manager detected at ${this.root} (checked ${this.checked.join(", ")})`;
	}
}

/**
 * Raised when a root belongs to a package manager this package does not act
 * on, so detection names it instead of guessing a supported one.
 *
 * @remarks
 * yarn is that manager. A yarn repository declares its members in
 * `package.json#workspaces` exactly as npm does, so discovery, the root ascent
 * and the dependency graph work on it unchanged; what fails is everything that
 * runs or provisions a manager, parses its lockfile or launches its tools.
 * Reporting npm there would run the wrong manager against a yarn tree.
 *
 * `evidence` is the signal that identified the manager: its lockfile, or the
 * manifest field that names it.
 *
 * @public
 */
export class UnsupportedPackageManagerError extends Schema.TaggedError<UnsupportedPackageManagerError>()(
	"UnsupportedPackageManagerError",
	{
		/** The workspace root that was probed. */
		root: Schema.String,
		/** The unsupported manager the root belongs to. */
		manager: Schema.Literal("yarn"),
		/** The signal that identified it. */
		evidence: Schema.Literals(["yarn.lock", "package.json#devEngines.packageManager", "package.json#packageManager"]),
	},
) {
	/** Renders the root, manager and evidence into a one-line message. */
	override get message(): string {
		return `${this.root} is a ${this.manager} repository (${this.evidence}), and ${this.manager} is not a supported package manager: use npm, pnpm or bun`;
	}
}

/**
 * The markers probed, in priority order. Derived from the evidence vocabulary so
 * the failure path's `checked` and the success path's `evidence` cannot drift.
 */
const CHECKED = PackageManagerEvidence.literals;

/**
 * Every failure {@link PackageManagerDetector} can surface: no manager could be
 * attributed to the root, the root belongs to an unsupported manager, or the
 * root's `package.json` exists but cannot be read or parsed.
 *
 * @public
 */
export type PackageManagerDetectionFailure =
	PackageManagerDetectionError | UnsupportedPackageManagerError | WorkspaceManifestError;

/**
 * The detection result for a decided verdict: the detected manager, or the
 * unsupported-manager failure. Shared by the Effect and sync surfaces.
 *
 * @internal
 */
export const verdictResult = (
	root: string,
	verdict: PackageManagerVerdict,
): Result.Result<DetectedPackageManager, UnsupportedPackageManagerError> =>
	verdict._tag === "Unsupported"
		? Result.fail(new UnsupportedPackageManagerError({ root, manager: verdict.manager, evidence: verdict.evidence }))
		: Result.succeed(
				DetectedPackageManager.make({
					name: verdict.name,
					version: verdict.version,
					runtime: verdict.runtime,
					evidence: verdict.evidence,
				}),
			);

/**
 * The {@link PackageManagerDetector} service shape.
 *
 * @remarks
 * Exported so a consumer can type a bespoke double against the contract without
 * reaching into the class — the `WorkspaceDiscoveryShape` /
 * `PublishabilityDetectorShape` convention.
 *
 * @public
 */
export interface PackageManagerDetectorShape {
	/** Detect the package manager at a workspace root. */
	readonly detect: (root: string) => Effect.Effect<DetectedPackageManager, PackageManagerDetectionFailure>;
}

/**
 * Detects which package manager owns a workspace root.
 *
 * @remarks
 * **Lockfile evidence is the primary signal** — it is what says which manager
 * actually ran. Priority, first match wins: a `pnpm-workspace.yaml` means pnpm;
 * a bun lockfile *plus* a manifest field naming bun means bun; a root
 * `package.json` with a `workspaces` field falls back to npm.
 *
 * The manifest conjunction is deliberate: a stray bun lockfile in an npm repo
 * is common, and only a declared manager name disambiguates it.
 *
 * A yarn repository fails with {@link UnsupportedPackageManagerError} instead
 * of falling back to npm: a manifest field naming yarn decides it, and so does
 * a `yarn.lock` that is the root's only lockfile when the manifest names no
 * manager.
 *
 * **Two manifest fields declare a manager, and they are not interchangeable.**
 * Corepack reads both, and this is the rule that falls out of how it treats
 * them:
 *
 * - `devEngines.packageManager.name` is authoritative for the **name**.
 *   Corepack *errors* when a top-level `packageManager` disagrees with it (per
 *   `devEngines.packageManager.onFail`), so where both are present and disagree,
 *   `devEngines` is the one to believe. When `devEngines` names a manager, the
 *   top-level field's name is not consulted as a disambiguator at all.
 * - The top-level `packageManager` is authoritative for the exact **version**:
 *   it is the field that carries the integrity hash. Where both name the same
 *   manager, its version wins; where it is absent, `devEngines.packageManager.version`
 *   supplies the version instead.
 *
 * A version is reported **only when the field it came from names the manager
 * that was actually detected**. A `packageManager: "bun@1.2.0"` in a pnpm
 * workspace says nothing about pnpm's version, so no version is reported — and the same
 * discipline applies to `devEngines`.
 *
 * Malformed manifest *hints* are ignored rather than fatal, matching corepack: a
 * non-object or array `devEngines.packageManager`, a `name` containing `@`, or a
 * version that is not an exact version cannot turn a detectable workspace into a
 * detection failure. A manifest that exists but cannot be **read or parsed** is a
 * different thing entirely and fails with a `WorkspaceManifestError` — a corrupt
 * root manifest is a real problem, not a missing hint.
 *
 * @public
 */
export class PackageManagerDetector extends Context.Service<PackageManagerDetector, PackageManagerDetectorShape>()(
	"@effected/workspaces/PackageManagerDetector",
) {
	/** Builds the service over core `FileSystem` and `Path`. */
	static readonly make: Effect.Effect<
		{ readonly detect: (root: string) => Effect.Effect<DetectedPackageManager, PackageManagerDetectionFailure> },
		never,
		FileSystem.FileSystem | Path.Path
	> = Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		const has = (root: string, file: string): Effect.Effect<boolean> =>
			fs.exists(path.join(root, file)).pipe(Effect.orElseSucceed(() => false));

		/**
		 * The root manifest, read and parsed **once** per detection.
		 *
		 * An absent manifest is `Option.none()` — a bun repo with no root
		 * `package.json` is unusual but not an error. A manifest that is present but
		 * unreadable, unparseable, or not a JSON object fails typed: those are
		 * corrupt-manifest conditions, and swallowing them would report "no manager
		 * declared" for a repo whose manifest is simply broken.
		 */
		const manifestOf = (root: string): Effect.Effect<Option.Option<Record<string, unknown>>, WorkspaceManifestError> =>
			Effect.gen(function* () {
				const packageJsonPath = path.join(root, "package.json");
				const exists = yield* fs.exists(packageJsonPath).pipe(Effect.orElseSucceed(() => false));
				if (!exists) return Option.none<Record<string, unknown>>();

				const content = yield* fs
					.readFileString(packageJsonPath)
					.pipe(Effect.mapError((cause) => new WorkspaceManifestError({ packageJsonPath, kind: "read", cause })));

				// Both syntactic failures — not JSON, or JSON that is not an object —
				// are a corrupt manifest: kind "decode", the reason on the cause.
				const parsed = yield* Effect.fromResult(PackageJsonFormat.parseObjectResult(content)).pipe(
					Effect.mapError((cause) => new WorkspaceManifestError({ packageJsonPath, kind: "decode", cause })),
				);
				return Option.some(parsed);
			});

		const detect = Effect.fn("effected.workspaces.PackageManagerDetector.detect")(function* (root: string) {
			const manifest = yield* manifestOf(root);
			// Every marker's presence, gathered up front so the shared decision
			// stays pure; `has` already reads an unreadable marker as absent.
			const present = new Set(
				(yield* Effect.forEach(MARKER_FILES, (file) => has(root, file).pipe(Effect.map((hit) => (hit ? file : null))), {
					concurrency: "unbounded",
				})).filter(Predicate.isNotNull),
			);
			const decision = decidePackageManager(manifest, (file) => present.has(file));
			// Nothing matched, and the package REFUSES TO GUESS: a default is policy,
			// not detection. A caller who wants one writes `Effect.orElseSucceed`
			// where a reader can see it.
			if (decision === undefined) {
				return yield* Effect.fail(new PackageManagerDetectionError({ root, checked: CHECKED }));
			}
			return yield* Effect.fromResult(verdictResult(root, decision));
		}, SpanSeal.seal);

		return {
			detect: (root: string) =>
				detect(root).pipe(Effect.provideService(FileSystem.FileSystem, fs), Effect.provideService(Path.Path, path)),
		};
	});

	/** The live layer. */
	static readonly layer: Layer.Layer<PackageManagerDetector, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
		PackageManagerDetector,
		PackageManagerDetector.make,
	);

	/**
	 * The sanctioned in-memory double.
	 *
	 * @remarks
	 * **`detect` has no honest default, so an unstubbed call dies** — the
	 * `WorkspaceDiscovery.info` posture, for the same reason. A stand-in that
	 * answered `"pnpm"` would hand a consumer a fact nothing established, and it
	 * would contradict the very service it stands in for: the live detector's
	 * defining property is that it refuses to guess when no evidence matches.
	 * A double that guesses is worse than no double.
	 *
	 * Failing typed would be the subtler mistake: `PackageManagerDetectionError`
	 * reads as a legitimate "no manager here" answer, so a consumer would branch
	 * on it and proceed, never learning that the test simply forgot to stub.
	 *
	 * The defect is also not absorbed by `Effect.catch` or any typed-error
	 * handler — deliberately, so code under test with a best-effort `catch`
	 * around detection cannot make the mandatory stub look optional; the
	 * unstubbed call still fails the test.
	 *
	 * @param overrides - Members to supply; anything omitted dies on use.
	 *
	 * @example
	 * ```ts
	 * import { DetectedPackageManager, PackageManagerDetector } from "@effected/workspaces";
	 * import { Effect, Option } from "effect";
	 *
	 * const TestDetector = PackageManagerDetector.layerTest({
	 *   detect: () =>
	 *     Effect.succeed(
	 *       DetectedPackageManager.make({
	 *         name: "pnpm",
	 *         version: Option.none(),
	 *         runtime: "node",
	 *         evidence: "pnpm-workspace.yaml",
	 *       }),
	 *     ),
	 * });
	 * ```
	 */
	static readonly makeTest = (overrides: Partial<PackageManagerDetectorShape> = {}): PackageManagerDetectorShape => ({
		detect: () =>
			Effect.die(
				new Error(
					"PackageManagerDetector.makeTest: detect() was called but not stubbed — no honest default DetectedPackageManager exists for a test double; pass a `detect` override.",
				),
			),
		...overrides,
	});

	/**
	 * {@link PackageManagerDetector.makeTest} behind `Layer.succeed`.
	 *
	 * @remarks
	 * A parameterized layer factory mints a **fresh reference per call**, and
	 * layers memoize by reference — bind the result to a `const` and reuse it
	 * rather than calling `layerTest(...)` at each composition site.
	 *
	 * Pairs with `WorkspaceRoot.layerTest` and `WorkspaceDiscovery.layerTest` to
	 * stand up the whole discovery path with no filesystem at all.
	 */
	static readonly layerTest = (
		overrides: Partial<PackageManagerDetectorShape> = {},
	): Layer.Layer<PackageManagerDetector> =>
		Layer.succeed(PackageManagerDetector, PackageManagerDetector.makeTest(overrides));
}
