/**
 * The real `Store` over an in-memory SQLite database, for tests.
 *
 * @packageDocumentation
 */

import type * as Layer from "effect/Layer";
import { layerOver } from "../internal/sqlite.js";
import * as Store from "../Store.js";

/**
 * An in-memory (`:memory:`) `Store` layer for tests; each build is a fresh, empty database.
 *
 * @public
 */
export const layerTest = (
	options: Store.Options,
): Layer.Layer<Store.Store, Store.StoreError | Store.StoreMigrationError> =>
	layerOver(
		Store.layer(options),
		{ filename: ":memory:" },
		(cause) => new Store.StoreError({ operation: "setup", cause }),
	);
