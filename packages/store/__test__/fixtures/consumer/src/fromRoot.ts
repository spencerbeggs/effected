import { SqlCache, Store, Utf8Bytes } from "@effected/store";
import { Context, Effect, Schema } from "effect";

// No return annotation: the emitted declaration has to name the types itself.
export const status = Effect.flatMap(Store.Store, (store) => store.status);
export const memory = Store.layer({ migrations: [] });
export const members = SqlCache.throughVerbose("members", Schema.String)(Effect.succeed("ada"));
export const hello = Schema.decodeSync(Utf8Bytes.FromString)("hello");

export class Sessions extends Context.Service<Sessions, Store.Shape>()("app/Sessions") {}
export const sessionSql = Store.layerSqlClient(Sessions);
