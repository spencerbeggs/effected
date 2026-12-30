/**
 * The real `Store` over an in-memory SQLite database, for tests.
 *
 * @packageDocumentation
 */

import type * as Layer from "effect/Layer";
import { layerOver } from "../internal/sqlite.js";
import type { StoreMigrationError, StoreOptions } from "../Store.js";
import { Store, StoreError } from "../Store.js";

/**
 * An in-memory (`:memory:`) `Store` layer for tests; each build is a fresh, empty database.
 *
 * @public
 */
export const layerTest = (options: StoreOptions): Layer.Layer<Store, StoreError | StoreMigrationError> =>
	layerOver(Store.layer(options), { filename: ":memory:" }, (cause) => new StoreError({ operation: "setup", cause }));
