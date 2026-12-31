import { NodeSqlCache, NodeStore } from "@effected/store/node";
import { TestStore } from "@effected/store/testing";

export const store = NodeStore.layer({ filename: "state.db", migrations: [] });
export const cache = NodeSqlCache.layer({ filename: "cache.db" });
export const testStore = TestStore.layerMemory({ migrations: [] });
