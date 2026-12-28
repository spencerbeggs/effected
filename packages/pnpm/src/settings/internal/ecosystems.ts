import * as Schema from "effect/Schema";
import { closed } from "../../internal/sections.js";
import { Bool, Str, StringArray, entry } from "./schemas.js";

const Python = closed({
	enabled: Schema.optionalKey(Bool),
	executable: Schema.optionalKey(Str),
	overrides: Schema.optionalKey(StringArray),
	constraints: Schema.optionalKey(StringArray),
	extras: Schema.optionalKey(StringArray),
	groups: Schema.optionalKey(StringArray),
	versions: Schema.optionalKey(StringArray),
});

/** The non-JavaScript ecosystems pnpm manages, each documented on its own page (`cargo`, `python`). */
export const ecosystems = {
	cargo: entry("cargo", {
		schema: closed({ enabled: Schema.optionalKey(Bool) }),
		kind: "object",
		description: "Cargo dependency management for the workspace: whether pnpm manages Rust crates (`enabled`).",
		summary: "Enables pnpm's management of Rust crates in the workspace.",
		locations: ["workspace"],
		anchor: "cargo#cargoenabled",
	}),
	python: entry("python", {
		schema: Python,
		kind: "object",
		description:
			"Python dependency management for the workspace: whether pnpm manages Python packages, the interpreter, and the overrides, constraints, extras, groups and versions it resolves with.",
		summary: "Configures pnpm's management of Python packages in the workspace.",
		locations: ["workspace"],
		anchor: "python#pythonenabled",
	}),
} as const;
