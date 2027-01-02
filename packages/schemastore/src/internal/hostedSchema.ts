// How a `HostedSchema` is recognised across copies of this package. The class's own module sets the brand, and
// `defineConfig` reads it; `instanceof` fails for a value another copy made.

import * as Predicate from "effect/Predicate";
import type * as HostedSchema from "../HostedSchema.js";

/**
 * The key the brand lives under. `Symbol.for`, so each copy of this package finds the brand another copy set.
 *
 * @internal
 */
export const HostedSchemaBrand: unique symbol = Symbol.for("@effected/schemastore/HostedSchema");

/**
 * Whether a value is a `HostedSchema` from any copy of this package.
 *
 * @internal
 */
export const isHostedSchema = (value: unknown): value is HostedSchema.HostedSchema =>
	Predicate.hasProperty(value, HostedSchemaBrand) && value[HostedSchemaBrand] === true;
