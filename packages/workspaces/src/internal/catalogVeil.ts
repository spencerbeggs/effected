// What a span of this package may see in place of a catalog assembly failure that carries a child's output, or of a
// `Git` member's failure that carries git's. Applied with `@effected/commands`' `OutputVeil` around the spans that
// enclose a hook replay, a config-dependency fetch or a git read; the caller still receives the whole error.

import * as OutputVeil from "@effected/commands/OutputVeil";
import { Git } from "@effected/git";
import { CatalogAssemblyError } from "@effected/npm";

/**
 * Inside a span that encloses a hook replay, a fetch or a git read: see `OutputVeil`. A catalog assembly failure becomes
 * `CatalogAssemblyError.standIn` of it: its source, path and reason without a cause that could hold a child's output
 * (a `hooks` cause is where a replay's failure lands, and under the subprocess layer that is what the child printed,
 * the command error, or a fetch diagnosis quoting pnpm's stderr). A command error that reaches the
 * span on its own (a finalizer of the spawn died, so core elected it to a defect and no `CatalogAssemblyError` was
 * built around it) becomes its output-free stand-in, and so does a `Git` member's error (`Git.standIn`): an at-ref
 * read fails with git's `GitCommandError` as it is.
 */
export const veiledCatalogs = OutputVeil.veil((error) =>
	error instanceof CatalogAssemblyError
		? CatalogAssemblyError.standIn(error)
		: Git.standIn(OutputVeil.commandStandIn(error)),
);

/** Inside a span that encloses git reads alone (`ChangeDetector`): the success value and git's errors withheld. */
export const veiledGit = OutputVeil.veil(Git.standIn);
