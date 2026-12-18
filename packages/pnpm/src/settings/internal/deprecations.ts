import { Option } from "effect";
import type { PnpmSettingDeprecation, PnpmSettingSuccessorBehavior } from "../PnpmSetting.js";

// pnpm's advice is restated word for word: `DEPRECATED_SETTINGS` (pnpm 12) and
// `REMOVED_SETTINGS` (pnpm 13) in `crates/config/src/known_settings.rs`. The
// coverage tests hold both to the extracted fixtures.

const deprecation = (
	advice: PnpmSettingDeprecation["advice"],
	successorBehavior: PnpmSettingSuccessorBehavior,
	successor?: string,
	unreportedValues: ReadonlyArray<unknown> = [],
): PnpmSettingDeprecation => ({
	advice,
	successor: Option.fromUndefinedOr(successor),
	successorBehavior,
	unreportedValues,
});

/** The same advice from both majors. */
const both = (advice: string): PnpmSettingDeprecation["advice"] => ({ 12: advice, 13: advice });

const catalogPrune = deprecation(
	{
		12: 'use "catalog.unused" ("prune" for true, "ignore" for false) and move the catalog\'s packages under "catalog.entries"',
		13: 'set "unused: prune" in each catalog to prune, with the catalog\'s packages under "entries"',
	},
	"same",
	"catalog.unused",
);

const DEPRECATIONS: ReadonlyMap<string, PnpmSettingDeprecation> = new Map([
	["auditConfig", deprecation(both('move its "ignoreGhsas" to "audit.ignore"'), "same", "audit.ignore")],
	["auditLevel", deprecation(both('use "audit.level"'), "same", "audit.level")],
	["catalogPrune", catalogPrune],
	["cleanupUnusedCatalogs", catalogPrune],
	// `collect_key_issues` drops the report when the value is `false`, which nothing replaces.
	["dedupePeerDependents", deprecation(both("remove it"), "none", undefined, [false])],
	[
		"dedupePeers",
		// Both change the lockfile's peer references, in different formats.
		deprecation(
			{ 12: 'remove it, and set "lockfile.format: v13" if it is true', 13: "remove it" },
			"different",
			"lockfile.format",
		),
	],
	["enableGlobalVirtualStore", deprecation(both('use "virtualStoreType"'), "same", "virtualStoreType")],
	["ignoredOptionalDependencies", deprecation(both('use "overrides" with ":optional"'), "unverified", "overrides")],
	["namedRegistries", deprecation(both('use "prefix" in "registries"'), "unverified", "registries")],
	["nodeExperimentalPackageMap", deprecation(both('use "nodePackageMap.mode"'), "same", "nodePackageMap.mode")],
	["nodePackageMapType", deprecation(both('use "nodePackageMap.type"'), "same", "nodePackageMap.type")],
	["npmPath", deprecation({ 13: "remove it" }, "none")],
	// A rule silences a report; a `:peer` override replaces the declared range, and `"-"` removes the peer.
	["peerDependencyRules", deprecation(both('use "overrides" with ":peer"'), "different", "overrides")],
	[
		"registrySupportsTimeField",
		// The setting answers for every registry, `supportsTimeField` for the one declared.
		deprecation(both('use "supportsTimeField" in "registries"'), "different", "registries"),
	],
	[
		"sideEffectsCacheReadonly",
		deprecation(
			both('remove it, and set "sideEffectsCache.write: false" if it is true'),
			"same",
			"sideEffectsCache.write",
		),
	],
	["unsafePerm", deprecation({ 13: "remove it" }, "none")],
	["updateConfig", deprecation(both('use "update" and rename "ignoreDependencies" to "ignoreDeps"'), "same", "update")],
	["useBetaCli", deprecation({ 13: "remove it" }, "none")],
	[
		"warnUnusedOverrides",
		deprecation(
			both(
				'use "overrides.unused" ("warn" for true, "ignore" for false) and move the selectors under "overrides.rules"',
			),
			"same",
			"overrides.unused",
		),
	],
]);

/** What pnpm says about `name`, when a major deprecated or removed it. */
export const deprecationOf = (name: string): Option.Option<PnpmSettingDeprecation> =>
	Option.fromUndefinedOr(DEPRECATIONS.get(name));
