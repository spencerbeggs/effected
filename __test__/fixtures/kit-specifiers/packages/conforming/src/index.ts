import { Walk } from "@effected/provider";
import type { NodeWalk } from "@effected/provider/node";
import * as WalkModule from "@effected/provider/Walk";

// import "@effected/provider/node/NodeWalk";
export const quoted = 'import "@effected/provider/internal/secret"';
export const all = [Walk, WalkModule];
export type Node = typeof NodeWalk;
