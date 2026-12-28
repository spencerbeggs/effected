// The section helpers the root's `PnpmPackageMap` and the `./settings`
// catalog share. They live under the root so the root never reaches the
// catalog; the catalog imports them from here.

import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

/** Any mapping: the outer shape a closed section is checked against. */
const UnknownRecord = Schema.Record(Schema.String, Schema.Unknown);

/**
 * A struct that refuses keys it does not declare, whatever decode options the
 * caller passes, as pnpm's `deny_unknown_fields` sections do.
 *
 * @internal
 */
export const closed = <const Fields extends Schema.Struct.Fields>(fields: Fields) => {
	const allowed: ReadonlySet<string> = new Set(Object.keys(fields));
	return UnknownRecord.check(
		Schema.makeFilter((record) => {
			const unknown = Object.keys(record).filter((key) => !allowed.has(key));
			return unknown.length === 0 ? true : `Unknown key${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}`;
		}),
	).pipe(Schema.decodeTo(Schema.Struct(fields), SchemaTransformation.passthrough({ strict: false })));
};

/**
 * What pnpm does about an entry of a package map's structured form that matched
 * nothing (`overrides.unused`, `permissions.unused`): pnpm 12's `WarningPolicy`.
 *
 * @internal
 */
export const UnusedPolicy = Schema.Literals(["warn", "ignore"]);
