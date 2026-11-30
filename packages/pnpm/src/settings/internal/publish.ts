import { Bool, Str, Unsigned, entry } from "./schemas.js";

/** The `pnpm pack`, `pnpm publish` and `pnpm version` settings. */
export const publish = {
	access: entry("access", {
		schema: Str,
		kind: "string",
		description:
			"Sets the default for `--access`, `public` or `restricted`. When unset, pnpm uses `publishConfig.access` from the package's `package.json`. When set, it takes precedence over `publishConfig.access`. A file value is passed on unchecked, for the registry to refuse; only `PNPM_CONFIG_ACCESS` is held to the two values.",
		summary: "The default access level, public or restricted, that pnpm publish gives a package.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
		anchor: "cli/publish#access",
	}),
	gitChecks: entry("gitChecks", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true` (the default), `pnpm publish` verifies the git working tree is clean, on the expected branch, and up to date with the remote before publishing.",
		summary: "Makes pnpm publish check that the git tree is clean, current and on the publish branch.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
	}),
	gitTagVersion: entry("gitTagVersion", {
		schema: Bool,
		kind: "boolean",
		description: "Whether `pnpm version` creates a git commit and tag for the bump; `false` skips both.",
		summary: "Whether pnpm version creates a git commit and tag for the bump.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: true,
	}),
	provenance: entry("provenance", {
		schema: Bool,
		kind: "boolean",
		description:
			"Whether `pnpm publish` attaches a provenance attestation. Unset lets trusted publishing decide from the package's visibility.",
		summary: "Whether pnpm publish attaches a provenance attestation.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		anchor: "cli/publish#provenance",
	}),
	publishBranch: entry("publishBranch", {
		schema: Str,
		kind: "string",
		description: "The branch `pnpm publish` allows when git checks run. `None` allows `master` or `main`.",
		summary: "The git branch pnpm publish allows publishing from.",
		locations: ["workspace", "env"],
		envFormat: "text",
		anchor: "cli/publish#publishbranch",
	}),
	publishWaitTimeout: entry("publishWaitTimeout", {
		schema: Unsigned,
		kind: "number",
		description: "Maximum time in milliseconds to wait for published versions and their tarballs to become available.",
		summary: "How many milliseconds pnpm publish waits for published versions to become available.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		anchor: "cli/publish#publishwaittimeout",
	}),
	skipManifestObfuscation: entry("skipManifestObfuscation", {
		schema: Bool,
		kind: "boolean",
		description: "Keep the publish-only manifest fields in packed manifests.",
		summary: "Keeps the publish-only manifest fields in packed manifests.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	tagVersionPrefix: entry("tagVersionPrefix", {
		schema: Str,
		kind: "string",
		description:
			"Prefix prepended to the version when `pnpm version` creates its git tag, and stripped when `pnpm version from-git` reads the version back from the latest tag.",
		summary: "The prefix pnpm version puts before the version in its git tags.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
	}),
} as const;
