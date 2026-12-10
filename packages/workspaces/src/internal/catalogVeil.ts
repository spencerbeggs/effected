// What a span of this package may see in place of a catalog assembly failure that carries a child's output. Applied
// with `@effected/commands`' `OutputVeil` around the spans that enclose a hook replay or a config-dependency fetch; the
// caller still receives the whole error.

import { OutputVeil } from "@effected/commands";
import { CatalogAssemblyError } from "@effected/npm";

/**
 * A `hooks`-source `CatalogAssemblyError` with its cause withheld: the source, path and reason stay. The cause is
 * where a replay's failure lands, and under the subprocess layer that is what the child printed (the pnpmfile's
 * serialized error, or the command error) or a fetch diagnosis quoting pnpm's stderr. A nested assembly error is
 * rebuilt the same way, so the outer message (which defers to it) quotes nothing either.
 */
const catalogStandIn = (error: CatalogAssemblyError): CatalogAssemblyError => {
	const cause =
		error.cause instanceof CatalogAssemblyError
			? catalogStandIn(error.cause)
			: error.source === "hooks"
				? new Error("the hook replay's cause is withheld from this span; the caller's error carries it")
				: error.cause;
	if (cause === error.cause) return error;
	return new CatalogAssemblyError({
		source: error.source,
		path: error.path,
		cause,
		...(error.reason === undefined ? {} : { reason: error.reason }),
	});
};

/**
 * Inside a span that encloses a hook replay or a fetch: see `OutputVeil`. A command error that reaches the span on its
 * own (a finalizer of the spawn died, so core elected it to a defect and no `CatalogAssemblyError` was built around
 * it) becomes its output-free stand-in.
 */
export const veiledCatalogs = OutputVeil.veil((error) =>
	error instanceof CatalogAssemblyError ? catalogStandIn(error) : OutputVeil.commandStandIn(error),
);
