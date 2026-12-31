import { degrading, layer } from "@effected/store/SqlCache";
import { fromMigratorRecord } from "@effected/store/Store";

// No namespace is in scope here, so the emitted declaration has to reach the types by a specifier of its own.
export const cache = layer({ maxEntries: 10 });
export const tolerant = degrading(cache);
export const migrations = fromMigratorRecord({});
