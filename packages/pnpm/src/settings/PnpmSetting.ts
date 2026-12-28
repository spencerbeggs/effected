import type * as Option from "effect/Option";
import type * as Schema from "effect/Schema";

/**
 * A source pnpm 12 reads a setting from: the project's `pnpm-workspace.yaml`
 * (`"workspace"`), an `.npmrc` file (`"npmrc"`), pnpm's global `config.yaml`
 * (`"global"`), or a `PNPM_CONFIG_*` environment variable (`"env"`).
 *
 * @remarks
 * `"npmrc"` records where pnpm reads a setting, not a source this package
 * reads: `PnpmSettings` and `PnpmSettingsCatalog.read` take nothing from an
 * `.npmrc` file. Read the npmrc half of a registry, proxy or TLS setting with
 * `@effected/npm`'s `NpmConfig`.
 *
 * @public
 */
export type PnpmSettingLocation = "workspace" | "npmrc" | "global" | "env";

/**
 * The broad shape of a setting's value, for rendering documentation and
 * synthesizing samples: the descriptor kinds `rolldown-pnpm-config` uses,
 * plus `"stringRecordRecord"` for the one shape they had no kind for.
 *
 * @remarks
 * `"enum"` is a closed set of strings; `"union"` mixes value types (a boolean
 * or a word, a word or an object); `"object"` is a mapping with named keys.
 * `"stringRecordRecord"` is a mapping of mappings from strings to strings, the
 * shape of `catalogs` (catalog name, then dependency name, then range); a
 * consumer that only knows the older kinds can read it as `"unknownRecord"`.
 *
 * @public
 */
export type PnpmSettingKind =
	| "boolean"
	| "number"
	| "string"
	| "enum"
	| "union"
	| "stringArray"
	| "stringRecord"
	| "booleanRecord"
	| "unknownRecord"
	| "stringArrayRecord"
	| "stringRecordRecord"
	| "object";

/**
 * How pnpm 12 reads a setting's `PNPM_CONFIG_*` variable.
 *
 * @remarks
 * - `"json"`: a JSON document, typed strictly (`true`, never `yes` or
 *   `"true"`); a value that does not parse is ignored.
 * - `"text"`: the value as written.
 * - `"jsonOrText"`: a JSON document, else the value as a JSON string; an
 *   enumerated setting reads `hoisted` and `"hoisted"` alike.
 * - `"flag"`: as `"jsonOrText"`, except that a value that matches nothing reads
 *   as `true` (`verifyDepsBeforeRun`).
 * - `"subkeys"`: the section is read from one variable per key
 *   (`PNPM_CONFIG_NODE_PACKAGE_MAP_MODE`), never under the setting's own name.
 *
 * @public
 */
export type PnpmSettingEnvFormat = "json" | "text" | "jsonOrText" | "flag" | "subkeys";

/**
 * A pnpm major the settings catalog describes.
 *
 * @public
 */
export type PnpmMajor = 12 | 13;

/**
 * How a deprecated setting's successor compares with it.
 *
 * @remarks
 * - `"same"`: the successor does the same thing, so the value can move.
 * - `"different"`: pnpm names a successor, but moving the value changes what
 *   pnpm does.
 * - `"unverified"`: pnpm's docs call the successor a replacement, and nothing
 *   here established that every value behaves the same.
 * - `"none"`: there is no successor; pnpm says to remove the setting.
 *
 * @public
 */
export type PnpmSettingSuccessorBehavior = "same" | "different" | "unverified" | "none";

/**
 * What pnpm says about a setting it deprecated or removed.
 *
 * @public
 */
export interface PnpmSettingDeprecation {
	/**
	 * pnpm's own advice, word for word, for each major that reports the setting.
	 * pnpm 12 reports a setting it still reads, pnpm 13 one it no longer reads;
	 * a major with no key says nothing about the setting.
	 */
	readonly advice: { readonly [Major in PnpmMajor]?: string };
	/** The setting, or the key inside one (`audit.level`), that replaces it. */
	readonly successor: Option.Option<string>;
	/** Whether the successor does the same thing. */
	readonly successorBehavior: PnpmSettingSuccessorBehavior;
	/**
	 * The first pnpm 12 version that reads the successor: `12.24.0` for
	 * `overrides.unused`. An older one fails on it or ignores it. `None` when
	 * there is no successor, or its first version is not established.
	 */
	readonly successorSince: Option.Option<string>;
	/** Values pnpm 12 reads without reporting the setting as deprecated. */
	readonly unreportedValues: ReadonlyArray<unknown>;
}

/**
 * What an `updateConfig` hook receives for a setting that no source sets.
 *
 * @remarks
 * pnpm hands a hook its resolved configuration, so most defaults arrive as
 * values and look like values somebody chose.
 *
 * - `"absent"`: the hook's input has no such key. A key that is there was set,
 *   directly or through something in `derivedFrom`.
 * - `"fixed"`: always `value`. Treat an object as unordered.
 * - `"computed"`: worked out from the machine, the project or the command;
 *   `detail` says how.
 *
 * `derivedFrom` names what else changes the value that arrives here while this
 * setting is unset: with `hoist: false` a hook receives no `hoistPattern`. Each
 * is a setting, or the one key of a setting that has the effect, as a path:
 * `allowUnusedPatches` follows `patchedDependencies.unused` and not the patches
 * themselves. `permissions` stands for the `build` of any package in it.
 *
 * A received value equal to `value` is not proof that nothing set it: a
 * project may write the default out, and pnpm does not tell a hook which
 * settings were set. `PnpmSettings.origin`, over the workspace file in the
 * input's `workspaceDir`, the `config.yaml` in its `configDir` and the
 * environment, does.
 *
 * @public
 */
export type PnpmSettingUnset =
	| { readonly kind: "absent"; readonly derivedFrom: ReadonlyArray<string> }
	| { readonly kind: "fixed"; readonly value: unknown; readonly derivedFrom: ReadonlyArray<string> }
	| {
			readonly kind: "computed";
			readonly from: "machine" | "project" | "command";
			readonly detail: string;
			readonly derivedFrom: ReadonlyArray<string>;
	  };

/**
 * What an `updateConfig` hook receives for a setting, and what pnpm does with
 * it when the hook returns it.
 *
 * @remarks
 * pnpm compares what the hooks return with what they were given and applies
 * the keys that changed. `read` says whether a changed value reaches pnpm's
 * configuration; it does not say that pnpm repeats work it did before the hook
 * ran. A key set on the command line keeps its command-line value.
 *
 * @public
 */
export interface PnpmSettingHook {
	/**
	 * `"value"`: the returned value is applied. `"options"`: only the options
	 * beside the section's package map are applied, and the map is ignored.
	 * `"never"`: the returned value is ignored.
	 */
	readonly read: "value" | "options" | "never";
	/**
	 * Decodes the shape a hook may return; `None` when `read` is `"never"`. A
	 * value outside it fails the command.
	 */
	readonly schema: Option.Option<Schema.Codec<unknown, unknown>>;
	/** What the value does differently when a hook returns it, when anything. */
	readonly note: Option.Option<string>;
	/** What the hook receives when no source sets the setting. */
	readonly unset: PnpmSettingUnset;
}

/**
 * One pnpm setting: what it accepts and where pnpm reads it, as plain data.
 *
 * @remarks
 * The entry carries facts about pnpm only. Merge strategy and enforcement are
 * a consumer's policy over the catalog, not part of an entry.
 *
 * An entry of `PnpmSettingsCatalog.entries` describes pnpm 12. The same
 * setting in `PnpmSettingsCatalog.byMajor[13]` describes pnpm 13, where its
 * schema, sources, default or hook handling may differ.
 *
 * The schema decodes a value as it reaches pnpm from a YAML file (a boolean
 * also from the words pnpm 12 coerces, a number also from canonical digits),
 * and rejects what pnpm 12's config crate refuses. A setting pnpm reads with
 * an explicit `null` meaning "clear the inherited value" accepts `null`.
 *
 * @typeParam A - The decoded value.
 * @public
 */
export interface PnpmSetting<A> {
	/** The camelCase key, as written in `pnpm-workspace.yaml`. */
	readonly name: string;
	/** Decodes the setting's value. */
	readonly schema: Schema.Codec<A, unknown>;
	/** The broad shape of the value. */
	readonly kind: PnpmSettingKind;
	/**
	 * What the setting does, in one or two sentences of pnpm's docs: markdown,
	 * and not always readable away from the paragraph it opens.
	 */
	readonly description: string;
	/**
	 * What the setting does, as one plain-text sentence that stands on its own:
	 * no markdown, at most 120 characters, ending with a period. Written for a
	 * table or a completion list, where `description` would not render.
	 */
	readonly summary: string;
	/** The sources pnpm 12 reads the setting from; empty when it reads it from none. */
	readonly locations: ReadonlyArray<PnpmSettingLocation>;
	/** How pnpm parses the setting's environment variable; absent when pnpm reads none. */
	readonly envFormat?: PnpmSettingEnvFormat;
	/**
	 * pnpm's default as its docs give it, when it is one fixed value. `None` when
	 * it is computed, absent or not recorded here; `hook.unset` holds what pnpm
	 * itself resolves an unset setting to.
	 */
	readonly default: Option.Option<unknown>;
	/**
	 * Where pnpm's docs describe the setting, as `<page>#<heading id>` relative
	 * to the docs root (`settings/network#fetchretries`,
	 * `workspaces#linkworkspacepackages`): prefix `https://pnpm.io/` for a link.
	 * `None` when no heading in pnpm's docs names the setting, which holds for
	 * deprecated spellings and for settings documented only as a command-line
	 * flag.
	 */
	readonly anchor: Option.Option<string>;
	/**
	 * The first pnpm 12 version that reads the setting written as an object of
	 * named options, for a setting that also takes a plain value or a map:
	 * `12.24.0` for `overrides` with `rules`. An older one fails on the object
	 * or ignores the setting. An option inside the object may be newer still, as
	 * `lockfile.format` is. `None` for a setting with one form.
	 */
	readonly objectFormSince: Option.Option<string>;
	/** The pnpm majors that read the setting from any source; empty when none does. */
	readonly majors: ReadonlyArray<PnpmMajor>;
	/** What pnpm says about the setting, when a major deprecated or removed it. */
	readonly deprecation: Option.Option<PnpmSettingDeprecation>;
	/** What pnpm does with the setting when an `updateConfig` hook returns it. */
	readonly hook: PnpmSettingHook;
}
