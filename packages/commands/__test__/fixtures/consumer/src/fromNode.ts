import { ModuleResolver, NodePrebuiltBinary, NodeRunOnce } from "@effected/commands/node";

// Each error and port is named through the namespace the call came from, or through a module subpath of the root.
export const optional = ModuleResolver.loadOptional("sdk", { from: import.meta.url });
export const host = NodePrebuiltBinary.makeHost(import.meta.url);
export const liveness = NodeRunOnce.layerLiveness;
