// The typed projection of a manifest's `publishConfig`.
//
// A pure leaf: it imports `effect` alone, so the workerd-safe `./schema` entry
// can serve it without loading `WorkspacePackage`, whose module reaches the
// glob, lockfile and package.json packages.

import * as Schema from "effect/Schema";

/**
 * The `publishConfig` fields workspace tooling reads.
 *
 * @remarks
 * Deliberately narrow. `@effected/package-json` models `publishConfig` as an
 * open `Record<string, unknown>` for round-trip fidelity, which preserves every
 * key but types none of them; this is the typed projection of the handful that
 * decide *where, whether and as what* a package publishes. Unknown keys are
 * ignored, not rejected.
 *
 * @public
 */
export class PublishConfig extends Schema.Class<PublishConfig>("PublishConfig")({
	/** Scoped-package visibility. Its presence overrides `private`. */
	access: Schema.optionalKey(Schema.Literals(["public", "restricted"])),
	/** The registry to publish to. */
	registry: Schema.optionalKey(Schema.String),
	/** A subdirectory to publish instead of the package root. */
	directory: Schema.optionalKey(Schema.String),
	/**
	 * Whether workspace links point into `directory` during local development —
	 * pnpm symlinks the publish directory instead of the package root, so
	 * siblings resolve the built artifact they would install from the registry.
	 * Meaningful only alongside `directory`.
	 */
	linkDirectory: Schema.optionalKey(Schema.Boolean),
	/** The dist-tag to publish under. */
	tag: Schema.optionalKey(Schema.String),
	/**
	 * The name the package publishes under when it differs from its manifest
	 * `name`. An empty string is no rename, as pnpm's `published_name` reads it,
	 * so a reader of the registry name takes `name` only when it is non-empty.
	 */
	name: Schema.optionalKey(Schema.String),
}) {}
