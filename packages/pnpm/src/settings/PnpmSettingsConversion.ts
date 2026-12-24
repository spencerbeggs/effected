/**
 * A deprecated setting `PnpmSettingsCatalog.convertDeprecated` took out of the
 * document.
 *
 * @public
 */
export interface PnpmSettingConversion {
	/** The deprecated setting. */
	readonly setting: string;
	/**
	 * `"moved"`: its value is now at `to`. `"superseded"`: the document's own
	 * value at `to` already won over it, so pnpm ignored it. For pnpm 13 a
	 * superseded `catalogPrune` still writes `catalog.unused`, which won for
	 * every catalog in pnpm 12, to each named catalog with no policy of its
	 * own. `"dropped"`: its
	 * value is what pnpm does without it.
	 */
	readonly outcome: "moved" | "superseded" | "dropped";
	/** The settings, or keys inside them (`audit.level`), that hold the value now, or that won; empty for `"dropped"`. */
	readonly to: ReadonlyArray<string>;
}

/**
 * A deprecated setting `PnpmSettingsCatalog.convertDeprecated` left in the
 * document.
 *
 * @public
 */
export interface PnpmSettingConversionFailure {
	/** The setting left as it was. */
	readonly setting: string;
	/**
	 * `"BehaviorDiffers"`: the successor would change what pnpm does.
	 * `"Unverified"`: pnpm names a successor that is not established to behave
	 * the same. `"NoSuccessor"`: nothing replaces the value. `"InvalidValue"`:
	 * the setting, or the successor it would move into, holds a value pnpm
	 * refuses. `"Conflict"`: the document leaves the successor nowhere to go.
	 * `"TargetTooOld"`: the pnpm version converted for does not read the
	 * successor yet.
	 */
	readonly reason: "BehaviorDiffers" | "Unverified" | "NoSuccessor" | "InvalidValue" | "Conflict" | "TargetTooOld";
	/** Why, in one sentence. */
	readonly detail: string;
}

/**
 * What `PnpmSettingsCatalog.convertDeprecated` returns.
 *
 * @public
 */
export interface PnpmSettingsConversion {
	/** The converted document: a new object, sharing the values it did not change. */
	readonly settings: Readonly<Record<string, unknown>>;
	/** The deprecated settings taken out, in a fixed order. */
	readonly converted: ReadonlyArray<PnpmSettingConversion>;
	/** The deprecated or removed settings still in the document, in a fixed order. */
	readonly unconverted: ReadonlyArray<PnpmSettingConversionFailure>;
}
