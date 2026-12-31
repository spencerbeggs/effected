// A program that keeps a `Store` over a client of its own, as one on another runtime than Node does. It prints the
// number of statements the client was asked to run, and what `status` reports.
import { Store } from "@effected/store";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

let statements = 0;
/** `sql\`…\`` answers no rows, and `sql("name")` the identifier it quotes. */
const client = (first) => {
	if (!Array.isArray(first)) return first;
	statements += 1;
	return Effect.succeed([]);
};

const StoreLive = Store.layer({ migrations: [] }).pipe(Layer.provide(Layer.succeed(SqlClient.SqlClient, client)));

const status = await Effect.runPromise(
	Effect.gen(function* () {
		return yield* (yield* Store.Store).status;
	}).pipe(Effect.provide(StoreLive)),
);
process.stdout.write(JSON.stringify({ statements, status }));
