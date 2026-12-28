import * as Option from "effect/Option";
import type { PnpmSettingDeprecation, PnpmSettingSuccessorBehavior } from "../PnpmSetting.js";

// pnpm's advice is restated word for word: `DEPRECATED_SETTINGS` (pnpm 12) and
// `REMOVED_SETTINGS` (pnpm 13) in `crates/config/src/known_settings.rs`. The
// coverage tests hold both to the extracted fixtures.
//
// Each first version was measured: `pnpm install --lockfile-only` over the
// successor, and over a badly typed value of it, which fails only where pnpm
// reads the key, on every pnpm 12 release. pnpm accepts an unknown key inside a
// section in silence, so a file that loads proves nothing by itself. The two
// `overrides` successors are selectors, which any pnpm 12 loads, so when pnpm
// began to act on them is not known.

const deprecation = (
	advice: PnpmSettingDeprecation["advice"],
	successorBehavior: PnpmSettingSuccessorBehavior,
	successor?: string,
	successorSince?: string,
	unreportedValues: ReadonlyArray<unknown> = [],
): PnpmSettingDeprecation => ({
	advice,
	successor: Option.fromUndefinedOr(successor),
	successorBehavior,
	successorSince: Option.fromUndefinedOr(successorSince),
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
	"12.24.0",
);

const DEPRECATIONS: ReadonlyMap<string, PnpmSettingDeprecation> = new Map([
	["auditConfig", deprecation(both('move its "ignoreGhsas" to "audit.ignore"'), "same", "audit.ignore", "12.0.0")],
	["auditLevel", deprecation(both('use "audit.level"'), "same", "audit.level", "12.0.0")],
	["catalogPrune", catalogPrune],
	["cleanupUnusedCatalogs", catalogPrune],
	// `collect_key_issues` drops the report when the value is `false`, which nothing replaces.
	["dedupePeerDependents", deprecation(both("remove it"), "none", undefined, undefined, [false])],
	[
		"dedupePeers",
		// Both change the lockfile's peer references, in different formats.
		deprecation(
			{ 12: 'remove it, and set "lockfile.format: v13" if it is true', 13: "remove it" },
			"different",
			"lockfile.format",
			"12.19.0",
		),
	],
	["enableGlobalVirtualStore", deprecation(both('use "virtualStoreType"'), "same", "virtualStoreType", "12.0.0")],
	["ignoredOptionalDependencies", deprecation(both('use "overrides" with ":optional"'), "unverified", "overrides")],
	["namedRegistries", deprecation(both('use "prefix" in "registries"'), "unverified", "registries", "12.0.0")],
	[
		"nodeExperimentalPackageMap",
		deprecation(both('use "nodePackageMap.mode"'), "same", "nodePackageMap.mode", "12.13.0"),
	],
	["nodePackageMapType", deprecation(both('use "nodePackageMap.type"'), "same", "nodePackageMap.type", "12.13.0")],
	["npmPath", deprecation({ 13: "remove it" }, "none")],
	// A rule silences a report; a `:peer` override replaces the declared range, and `"-"` removes the peer.
	["peerDependencyRules", deprecation(both('use "overrides" with ":peer"'), "different", "overrides")],
	[
		"registrySupportsTimeField",
		// The setting answers for every registry, `supportsTimeField` for the one declared.
		deprecation(both('use "supportsTimeField" in "registries"'), "different", "registries", "12.0.0"),
	],
	[
		"sideEffectsCacheReadonly",
		deprecation(
			both('remove it, and set "sideEffectsCache.write: false" if it is true'),
			"same",
			"sideEffectsCache.write",
			"12.1.0",
		),
	],
	["unsafePerm", deprecation({ 13: "remove it" }, "none")],
	[
		"updateConfig",
		deprecation(both('use "update" and rename "ignoreDependencies" to "ignoreDeps"'), "same", "update", "12.0.0"),
	],
	["useBetaCli", deprecation({ 13: "remove it" }, "none")],
	[
		"warnUnusedOverrides",
		deprecation(
			both(
				'use "overrides.unused" ("warn" for true, "ignore" for false) and move the selectors under "overrides.rules"',
			),
			"same",
			"overrides.unused",
			"12.24.0",
		),
	],
]);

/** What pnpm says about `name`, when a major deprecated or removed it. */
export const deprecationOf = (name: string): Option.Option<PnpmSettingDeprecation> =>
	Option.fromUndefinedOr(DEPRECATIONS.get(name));
