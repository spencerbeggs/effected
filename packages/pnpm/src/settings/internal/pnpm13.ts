import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { closed } from "../../internal/sections.js";
import type { PnpmSetting } from "../PnpmSetting.js";
import { hookOf } from "./hooks.js";
import { REMOVED_IN_13 } from "./majors.js";
import { StringRecord } from "./schemas.js";

/** A named catalog in pnpm 13: the map, or a section holding it under `entries` beside `unused`. */
const Catalogs13 = Schema.Record(
	Schema.String,
	Schema.Union([
		closed({ entries: StringRecord, unused: Schema.optionalKey(Schema.Literals(["ignore", "prune"])) }),
		StringRecord,
	]),
);

/**
 * What pnpm 13 changes about a setting both majors read; everything else is
 * the pnpm 12 entry. `patchedDependencies` and `skills` are absent on purpose:
 * 13.0.0-alpha.0 was cut before pnpm 12.30 extended them, so its narrower
 * reading is a matter of timing and not a change pnpm 13 makes.
 */
const CHANGES: Readonly<Record<string, Partial<PnpmSetting<unknown>>>> = {
	addMissingPeerTypes: { default: Option.some(true) },
	audit: { locations: ["workspace", "env"], envFormat: "subkeys" },
	autoDedupe: { default: Option.some(true) },
	catalogs: {
		schema: Catalogs13,
		kind: "unknownRecord",
		description:
			"The named catalogs: each maps dependency names to the version ranges `catalog:<name>` resolves to, or holds that map under `entries` beside `unused` (`ignore` or `prune`).",
	},
	// Not in pnpm's docs: read from what 13.0.0-alpha.0 resolves it to.
	failIfNoMatch: { default: Option.some(true) },
	// On when the project or the workspace root has a tsconfig.json.
	saveTypes: { default: Option.none() },
	virtualStoreType: { default: Option.some("global") },
};

const removed: ReadonlySet<string> = new Set(REMOVED_IN_13);

/** The pnpm 13 entries, from the pnpm 12 ones. */
export const entriesOn13 = (
	entries: Readonly<Record<string, PnpmSetting<unknown>>>,
): Readonly<Record<string, PnpmSetting<unknown>>> =>
	Object.freeze(
		Object.fromEntries(
			Object.entries(entries)
				.filter(([name]) => !removed.has(name))
				.map(([name, entry]) => {
					const changed = { ...entry, ...(Object.hasOwn(CHANGES, name) ? CHANGES[name] : {}) };
					return [name, { ...changed, hook: hookOf(name, changed.schema, changed.default, 13) }];
				}),
		),
	);
