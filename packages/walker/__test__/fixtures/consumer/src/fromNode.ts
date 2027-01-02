import * as Walker from "@effected/walker/Walker";
import { NodeSyncPort } from "@effected/walker/node";

export const port = NodeSyncPort.ops;

export const chain = (start: string) => Walker.ascendToMarkerSync(start, [".git"], NodeSyncPort.ops);
