/**
 * The pnpm 12 settings catalog: {@link PnpmSettingsCatalog}, one
 * {@link PnpmSetting} per setting pnpm reads in
 * `PnpmSettingsCatalog.entries`, and `PnpmSettingsCatalog.read`, a typed read of
 * one setting from `PnpmSettings`.
 *
 * @remarks
 * A subpath of its own: the catalog is one large object no bundler can
 * tree-shake, so the package root never reaches it.
 *
 * @packageDocumentation
 */

export type {
	PnpmMajor,
	PnpmSetting,
	PnpmSettingDeprecation,
	PnpmSettingEnvFormat,
	PnpmSettingHook,
	PnpmSettingKind,
	PnpmSettingLocation,
	PnpmSettingSuccessorBehavior,
	PnpmSettingUnset,
} from "./settings/PnpmSetting.js";
export {
	type Pnpm13Catalog,
	type Pnpm13SettingEntries,
	type Pnpm13SettingName,
	type PnpmSettingName,
	type PnpmSettingType,
	PnpmSettingsCatalog,
} from "./settings/PnpmSettingsCatalog.js";
export type {
	PnpmSettingConversion,
	PnpmSettingConversionFailure,
	PnpmSettingsConversion,
} from "./settings/PnpmSettingsConversion.js";
