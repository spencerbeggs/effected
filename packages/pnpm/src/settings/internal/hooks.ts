import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { PnpmMajor, PnpmSettingHook } from "../PnpmSetting.js";
import { REMOVED_IN_13 } from "./majors.js";
import { unsetOf } from "./unset.js";

// What `apply_hook_delta` (`crates/cli/src/config_deps/hooks/apply.rs`) does
// with a returned setting. It deserializes the changed keys in the shape of a
// settings file and applies them, so a setting takes its file shape unless
// it is listed here. The exceptions and the sections were each confirmed by
// running pnpm 12.30.1 and 13.0.0-alpha.0.

/**
 * The settings a returned value never changes: the three hidden from hooks
 * (`HIDDEN_FROM_HOOKS`), the ones only read before a hook runs, and `npmPath`,
 * which pnpm reads from nowhere.
 */
const NEVER: ReadonlySet<string> = new Set([
	"_auth",
	"globalPackagesConfig",
	"macosBackup",
	"npmPath",
	"npmrcAuthFile",
	"packages",
	"symlinkedLockfileTargetDirs",
]);

/** `catalogs` as a hook returns it on either major: flat maps, the default catalog under `default`. */
const FlatCatalogs = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String));

const note = (name: string, major: PnpmMajor): string | undefined => {
	switch (name) {
		case "catalog":
			return `The entries are ignored: return them in \`catalogs.default\`.${
				major === 13 ? " A returned `unused` prunes nothing: pnpm 13 prunes by the policies in the workspace file." : ""
			}`;
		case "catalogs":
			return "Holds the default catalog too, under `default`. Only flat maps are read: a catalog written as `{ entries, unused }` fails the command.";
		case "overrides":
			return "pnpm never warns about an unused selector that a hook added, whatever `unused` says.";
		case "sideEffectsCache":
			return "In the object form, a `read` or `write` left out keeps its current value instead of turning on.";
		default:
			return undefined;
	}
};

const removed: ReadonlySet<string> = new Set(REMOVED_IN_13);

/**
 * What pnpm `major` hands a hook for `name` and does with it when a hook
 * returns it; `schema` is its file shape and `fallback` its default.
 */
export const hookOf = (
	name: string,
	schema: Schema.Codec<unknown, unknown>,
	fallback: Option.Option<unknown>,
	major: PnpmMajor,
): PnpmSettingHook => {
	const unset = unsetOf(name, fallback, major, (setting) => major === 12 || !removed.has(setting));
	return NEVER.has(name)
		? { read: "never", schema: Option.none(), note: Option.none(), unset }
		: {
				read: name === "catalog" ? "options" : "value",
				schema: Option.some(name === "catalogs" ? FlatCatalogs : schema),
				note: Option.fromUndefinedOr(note(name, major)),
				unset,
			};
};
