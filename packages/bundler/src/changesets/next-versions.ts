import type { ReleaseContext } from "@effected/changesets";
import { ChangesetConfig, ReleaseManager, ReleasePlan } from "@effected/changesets";
import { WorkspaceDiscovery, Workspaces } from "@effected/workspaces";
import type { FileSystem, Path } from "effect";
import { Effect, Result } from "effect";

/**
 * Result of resolving next release versions for a workspace.
 *
 * @public
 */
export interface NextVersions {
	/** Monorepo root containing `.changeset/` (or `cwd` when no workspace was found). */
	readonly root: string;
	/** Canonical package name `->` next release version (current version when unbumped). */
	readonly versions: ReadonlyMap<string, string>;
	/**
	 * Every private package the pending changesets would bump, `->` the version it would take, that keeps its current
	 * version because `privatePackages.version` is off in `.changeset/config.json`. `changeset version` skips the same
	 * packages and says nothing.
	 */
	readonly heldPrivate: ReadonlyMap<string, string>;
}

/** The {@link NextVersions.heldPrivate} of a plan: what the same plan would bump with the setting on. */
const heldPrivateOf = (
	{ plan, packages, config }: ReleaseContext,
	manager: ReleaseManager,
): ReadonlyMap<string, string> => {
	// A pnpm-native plan reads no `config.json`, so the setting holds nothing back there.
	if (config.privatePackages.version || manager === "pnpm" || plan.changesets.length === 0) return new Map();
	const named = packages.filter((pkg) => !pkg.isRootWorkspace);
	// The fallback `ReleasePlan.readWithContext` plans with: a workspace may hold nothing but its root.
	const members = named.length > 0 ? named : packages;
	const held = new Map(
		members.flatMap((pkg) => (pkg.private && pkg.version !== undefined ? [[pkg.name, pkg.version] as const] : [])),
	);
	if (held.size === 0) return new Map();
	const allowed = ReleasePlan.assemble({
		packages: members,
		changesets: plan.changesets,
		config: ChangesetConfig.make({ ...config, privatePackages: { ...config.privatePackages, version: true } }),
		...(plan.preState === undefined ? {} : { pre: plan.preState }),
	});
	if (Result.isFailure(allowed)) return new Map();
	return new Map(
		allowed.success.releases.flatMap(({ name, newVersion }) => {
			const current = held.get(name);
			return current === undefined || current === newVersion ? [] : [[name, newVersion] as const];
		}),
	);
};

/**
 * Resolve the next release version of every workspace package from pending changesets.
 *
 * Walks up from `cwd` to the monorepo root via `@effected/workspaces`' `WorkspaceDiscovery`,
 * seeds the map with each package's CURRENT version, then overlays `newVersion` for
 * changeset-affected packages via `ReleasePlan.readWithContext`, including pre-release versions in pre
 * mode and fixed or linked groups. Never fails: any failure (not a workspace, missing
 * `.changeset/config.json`, an invalid config or `pre.json`, parse error) degrades to current
 * versions (or an empty map). So does a pnpm-native plan that releases two same-named projects,
 * which a name-keyed map cannot hold: `ReleasePlan.releasesByName` refuses it, and that
 * refusal is logged with `Effect.logDebug`, naming the package and its directories.
 * @public
 */
export const resolveNextVersions = (
	cwd: string,
): Effect.Effect<NextVersions, never, FileSystem.FileSystem | Path.Path> => {
	// A fresh composite layer per call: `cwd` differs per invocation and layers
	// memoize by reference, so root discovery must not be shared across calls.
	const workspace = Workspaces.layer({ cwd });
	return Effect.gen(function* () {
		const packages = yield* Effect.flatMap(WorkspaceDiscovery, (discovery) => discovery.listPackages()).pipe(
			Effect.provide(workspace),
		);
		// listPackages is root-first; the root package's path is the monorepo root.
		const rootDir = packages[0]?.isRootWorkspace ? packages[0].path : cwd;
		const versions = new Map<string, string>();
		let heldPrivate: ReadonlyMap<string, string> = new Map();
		for (const p of packages) {
			// Parity with the previous @manypkg/get-packages behavior: the root package was
			// never part of packages[] and therefore never seeded into the versions map.
			if (p.isRootWorkspace) continue;
			// A manifest with no `version` is a legal member (`@effected/workspaces` 0.19.0 retired
			// its `missingVersion` failure), and there is no current version to seed. The plan does not
			// list it either, even when a changeset names it, so the package is simply not in the map —
			// which is what an unknown version means to every consumer.
			if (p.version === undefined) continue;
			versions.set(p.name, p.version);
		}
		yield* ReleasePlan.readWithContext(rootDir).pipe(
			Effect.provide(workspace),
			// The map is keyed by name, so a pnpm plan releasing two same-named projects is refused
			// (AmbiguousPackageError) rather than letting one twin's version stand for both; like every
			// other failure here, the refusal leaves the current versions.
			Effect.flatMap((context) =>
				Effect.all({
					context: Effect.succeed(context),
					byName: Effect.fromResult(ReleasePlan.releasesByName(context.plan)),
					manager: ReleaseManager.detect(context.root),
				}),
			),
			// The one degrade a caller cannot infer from its own repository: logged at debug so a build
			// stamped with current versions can be traced to the twins that caused it.
			Effect.tapError((error) =>
				error._tag === "AmbiguousPackageError"
					? Effect.logDebug("next versions degraded to current versions: the plan releases same-named projects", {
							packageName: error.packageName,
							directories: error.directories,
						})
					: Effect.void,
			),
			// The plan includes type:"none" entries (unbumped dependents) whose newVersion equals the
			// current version, so overlaying every release is safe.
			Effect.tap(({ context, byName, manager }) =>
				Effect.sync(() => {
					for (const [name, r] of byName) versions.set(name, r.newVersion);
					heldPrivate = heldPrivateOf(context, manager);
				}),
			),
			// No `.changeset/config.json`, an invalid config or pre.json, or unreadable: keep current versions.
			Effect.orElseSucceed(() => undefined),
			Effect.catchDefect(() => Effect.void),
		);
		return { root: rootDir, versions, heldPrivate } satisfies NextVersions;
	}).pipe(
		// Not a workspace / cannot enumerate packages: optimistic becomes a full no-op.
		Effect.orElseSucceed((): NextVersions => ({ root: cwd, versions: new Map(), heldPrivate: new Map() })),
		Effect.catchDefect(() => Effect.succeed<NextVersions>({ root: cwd, versions: new Map(), heldPrivate: new Map() })),
	);
};
