/**
 * Effect service contracts for resolving pnpm `catalog:` and `workspace:`
 * dependency specifiers: {@link CatalogResolver} and
 * {@link WorkspaceResolver}, their pure no-op default layers, and the typed
 * errors they raise ({@link DependencyResolutionError} for a failed
 * resolution mechanism, {@link CatalogAssemblyError} for a failed catalog
 * assembly). Both contracts are shape-only — this package ships no
 * resolution logic beyond the no-op layers; a consumer at the application
 * boundary (e.g. `@effected/workspaces`) supplies the real implementation.
 * {@link Manifest} models a tolerant manifest and builds manifest-level
 * resolution on top of the per-specifier contracts.
 *
 * @packageDocumentation
 */

import * as Layer from "effect/Layer";
import { CatalogResolver } from "./CatalogResolver.js";
import { WorkspaceResolver } from "./WorkspaceResolver.js";

export { CatalogAssemblyError } from "./CatalogAssemblyError.js";
export { CatalogResolver } from "./CatalogResolver.js";
export {
	DependencyField,
	DependencyKind,
	DependencySection,
} from "./DependencySection.js";
export {
	CatalogSpecifier,
	type ClassifiedSpecifier,
	type DependencyProtocol,
	DependencySpecifier,
	type DependencySpecifierBrand,
	type DependencySpecifierStatics,
	DistTagSpecifier,
	InvalidDependencySpecifierError,
	RangeSpecifier,
	RawSpecifier,
	WorkspaceSpecifier,
	isValidDependencySpecifier,
} from "./DependencySpecifier.js";
export {
	CorepackIntegrityHash,
	type CorepackIntegrityHashStatics,
	type IntegrityAlgorithm,
	IntegrityHash,
	type IntegrityHashBrand,
	type IntegrityHashStatics,
	InvalidIntegrityHashError,
	InvalidSriIntegrityHashError,
	SriIntegrityHash,
	isValidIntegrityHash,
} from "./IntegrityHash.js";
export { LockfileDocumentError } from "./LockfileDocumentError.js";
export {
	Manifest,
	ManifestDecodeError,
	UnresolvedDependencyError,
} from "./Manifest.js";
export {
	NpmConfig,
	NpmConfigError,
	type NpmConfigLoadOptions,
	type NpmConfigSource,
	type NpmConfigSourcesOptions,
	NpmRegistryTls,
	NpmTransportSettings,
	type ProxyForOptions,
} from "./NpmConfig.js";
export { NpmExecutor } from "./NpmExecutor.js";
// Free-standing named exports, never gathered into a namespace object: a
// consumer that imports only the pure vocabulary (IntegrityHash, the
// specifier) must not link the HTTP client this module reaches. A namespace
// object is one live binding and would retain the whole graph — the
// config-file codec hazard, one package over.
export {
	DEFAULT_REGISTRY,
	NpmRegistry,
	type NpmRegistryShape,
	PublishTime,
	PublishedVersion,
	RegistryReadError,
	type RegistrySeed,
	type RegistryTarget,
	type SeededVersion,
	VersionManifest,
} from "./NpmRegistry.js";
export { NpmReleaseAge, NpmReleaseAgeError } from "./NpmReleaseAge.js";
export { NpmrcEntry, npmrcValue, npmrcValues, parseNpmrc } from "./Npmrc.js";
export { NpmWorkspacePatterns } from "./NpmWorkspacePatterns.js";
export { NpmWorkspacePatternsError } from "./NpmWorkspacePatternsError.js";
export { PackageLockDocument } from "./PackageLockDocument.js";
export {
	CachingPackageManager,
	type DefaultCacheDirectoryOptions,
	PackageManagerCache,
} from "./PackageManagerCache.js";
export { PackageManagerLockfile } from "./PackageManagerLockfile.js";
export {
	InvalidPackageManagerPinError,
	type PackageManagerInstallArgumentsOptions,
	PackageManagerPin,
	PackageManagerPinName,
} from "./PackageManagerPin.js";
export {
	type DryRunOutcome,
	type PackOptions,
	PackagePublish,
	type PackagePublishShape,
	PackedTarball,
	type ProvenancePublishOptions,
	type ProvenancePublishOutcome,
	type PublishAuthPath,
	type PublishOptions,
	type PublishOutcome,
	type RecordedProvenancePublish,
	type RecordedSetupAuth,
	type RecordingPackagePublish,
} from "./PackagePublish.js";
export {
	PackageTarball,
	type PackageTarballExtractOptions,
	type PackageTarballShape,
	TarballError,
} from "./PackageTarball.js";
export { PublishError } from "./PublishError.js";
export {
	type BasicCredential,
	BasicCredentialError,
	type PublishCredential,
	type RegistryCredential,
	type RegistryCredentialLookup,
	type TokenCredential,
	type WorkloadCredential,
	basicCredentialFromPairResult,
	workloadCredential,
} from "./RegistryCredential.js";
export {
	RegistryKind,
	classifyRegistry,
	registryDisplayName,
	registryHost,
	registryShortLabel,
} from "./RegistryKind.js";
export { DependencyResolutionError, WorkspaceResolver } from "./WorkspaceResolver.js";

/**
 * Composite no-op default layer merging {@link CatalogResolver.noop} and
 * {@link WorkspaceResolver.noop}. Provide it once at the application boundary
 * when a consumer only needs the resolver contracts to type-check while
 * resolving nothing (both `rangeOf` and `versionOf` return `Option.none()`).
 *
 * Bound to a const so it memoizes by reference — never expose it through a
 * getter, which would mint a fresh layer per access and defeat memoization.
 *
 * @example
 * ```ts
 * import { Effect, Option } from "effect";
 * import { CatalogResolver, Default, WorkspaceResolver } from "@effected/npm";
 *
 * const program = Effect.gen(function* () {
 *   const catalog = yield* CatalogResolver;
 *   const workspace = yield* WorkspaceResolver;
 *   return yield* Effect.all([
 *     catalog.rangeOf("effect", Option.none()),
 *     workspace.versionOf("@effected/semver"),
 *   ]);
 * });
 *
 * Effect.runPromise(Effect.provide(program, Default));
 * // => [Option.none(), Option.none()]
 * ```
 *
 * @public
 */
export const Default: Layer.Layer<CatalogResolver | WorkspaceResolver> = Layer.mergeAll(
	CatalogResolver.noop,
	WorkspaceResolver.noop,
);
