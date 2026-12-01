import { catalogs as declared } from "rolldown-pnpm-config/virtual/catalogs";

/**
 * The catalogs a consumer installs, as the plugin's `updateConfig` hook presents
 * them to pnpm: `effected` (the Effect family, the kit, the build chain
 * `effected package build` runs and the toolchain a package builds against) and
 * its `:peers` twin, whose ranges are floored to their minor for use in
 * `peerDependencies`.
 *
 * @public
 */
export const catalogs: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map([
	["effected", new Map(declared.get("effected") ?? [])],
	["effected:peers", new Map(declared.get("effected:peers") ?? [])],
]);
