// A second runtime handle on the WorkspaceDiscovery service, for modules that
// must not load `WorkspaceDiscovery.ts`.
//
// A Context service's runtime identity is its key string: two keys built from
// the same string occupy the same slot, so a layer that provides
// `WorkspaceDiscovery` satisfies a yield of this key. The type parameters come
// in through `import type`, which the compiler erases, so the requirement a
// caller sees is still `WorkspaceDiscovery`. `VersioningStrategy.detect` is the
// reason: it yields the discovery service, and its class is served by the
// workerd-safe `./schema` entry, whose graph must not reach discovery's
// filesystem, YAML and package-manager modules.

import * as Context from "effect/Context";
import type { WorkspaceDiscovery, WorkspaceDiscoveryShape } from "../WorkspaceDiscovery.js";

/** The key string `WorkspaceDiscovery` is declared with, shared so the two handles cannot drift. */
export const WORKSPACE_DISCOVERY_KEY = "@effected/workspaces/WorkspaceDiscovery";

/** `WorkspaceDiscovery`'s slot, reached without loading its module. */
export const WorkspaceDiscoveryKey = Context.Service<WorkspaceDiscovery, WorkspaceDiscoveryShape>(
	WORKSPACE_DISCOVERY_KEY,
);
