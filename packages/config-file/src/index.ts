/**
 * Composable config file loading for Effect: pluggable codecs, resolvers that
 * find the file, and merge strategies that combine several into one value.
 *
 * `JsonCodec` ships here; `JsoncCodec`, `YamlCodec` and `TomlCodec` ship from
 * the `@effected/config-file/jsonc`, `/yaml` and `/toml` subpaths, each backed
 * by an optional peer this entrypoint never reaches. Build a service with
 * `ConfigFile.Service` and `ConfigFile.layer`, or read one known path with
 * `ConfigFile.read`.
 *
 * @packageDocumentation
 */

export type { ConfigCodec } from "./ConfigCodec.js";
export { ConfigCodecError } from "./ConfigCodec.js";
export type { ConfigEventsShape } from "./ConfigEvent.js";
export { ConfigEvent, ConfigEventPayload, ConfigEvents, ConfigSourceRef } from "./ConfigEvent.js";
export type {
	ConfigEncodeError,
	ConfigEncodeOptions,
	ConfigFileOptions,
	ConfigFileShape,
	ConfigFileTestOptions,
	ConfigLoadError,
	ConfigReadAllOptions,
	ConfigReadAllResult,
	ConfigReadError,
	ConfigReadOptions,
	ConfigSaveError,
	ConfigUpdateError,
	ConfigWriteError,
} from "./ConfigFile.js";
export {
	ConfigDefaultPathMissingError,
	ConfigFile,
	ConfigFileNotFoundError,
	ConfigFileReadError,
	ConfigFileWriteError,
	ConfigIssueOrigin,
	ConfigValidationError,
} from "./ConfigFile.js";
export type { ConfigContributionOptions } from "./ConfigMerge.js";
export { ConfigMerge } from "./ConfigMerge.js";
export type { ConfigFileMigration, ConfigMigrationOptions } from "./ConfigMigration.js";
export { ConfigMigration, ConfigMigrationError, ConfigVersionError, VersionAccess } from "./ConfigMigration.js";
export type { LayerConfigProviderOptions } from "./ConfigProvider.js";
export { asConfigProvider, layerConfigProvider } from "./ConfigProvider.js";
export type { ConfigMatch, ConfigProbe, LocalOverlayOptions, UpwardWalkOptions } from "./ConfigResolver.js";
export { ConfigResolver } from "./ConfigResolver.js";
export { ConfigEncryptionError, EncryptedCodec, EncryptedCodecKey } from "./EncryptedCodec.js";
export { JsonCodec } from "./JsonCodec.js";
export type { ConfigSource, NonEmptySources, OverlayOptions } from "./MergeStrategy.js";
export { MergeStrategy } from "./MergeStrategy.js";
