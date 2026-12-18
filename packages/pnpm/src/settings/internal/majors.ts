import type { PnpmMajor } from "../PnpmSetting.js";

/** The settings pnpm 12 reads and pnpm 13 does not. */
export const REMOVED_IN_13 = [
	"auditConfig",
	"auditLevel",
	"catalogPrune",
	"cleanupUnusedCatalogs",
	"dedupePeerDependents",
	"dedupePeers",
	"enableGlobalVirtualStore",
	"ignoredOptionalDependencies",
	"namedRegistries",
	"nodeExperimentalPackageMap",
	"nodePackageMapType",
	"npmPath",
	"peerDependencyRules",
	"projectScopedOptionalPeers",
	"registrySupportsTimeField",
	"sideEffectsCacheReadonly",
	"unsafePerm",
	"updateConfig",
	"useBetaCli",
	"warnUnusedOverrides",
] as const;

const removed: ReadonlySet<string> = new Set(REMOVED_IN_13);

/** The majors that read `name`. No pnpm 12 source reads `npmPath`, which its docs still describe. */
export const majorsOf = (name: string): ReadonlyArray<PnpmMajor> =>
	name === "npmPath" ? [] : removed.has(name) ? [12] : [12, 13];
