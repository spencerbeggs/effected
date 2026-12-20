import { Schema } from "effect";
import { PNPM_PROVENANCE_FLOOR } from "./internal/pnpmFloor.js";

/**
 * A publish-workflow step failed.
 *
 * @remarks
 * `kind` is the routing surface, sized to the steps that actually exist:
 * `"auth"` (the npmrc could not be written), `"pack"` (`npm pack` failed),
 * `"publish"` (`npm publish` failed), `"output"` (npm ran but its `--json`
 * output was unreadable), `"digest"` (npm packed, but the tarball could not be
 * read back to hash it), `"executor"` (a pinned npm or pnpm was requested with
 * no launcher to fetch it), and three that `publishWithProvenance` raises
 * before anything is uploaded: `"manifest"` (the tarball's `package.json`
 * could not be read), `"registry-override"` (its `publishConfig` names a
 * registry, which pnpm would publish to in place of the one requested) and
 * `"pnpm-version"` (the pnpm that would publish is older than the floor, or
 * its version could not be read). There is deliberately no free-form `reason` string:
 * branch on `kind`, never on substrings of the message.
 *
 * A resident of its own module because both {@link NpmExecutor} and
 * `PackagePublish` raise it and `NpmExecutor` is imported *by* `PackagePublish`
 * — the same one-way-edge reasoning that puts `DependencyResolutionError` in
 * `WorkspaceResolver.ts` and `CatalogAssemblyError` in a leaf module.
 *
 * @public
 */
export class PublishError extends Schema.TaggedError<PublishError>()("PublishError", {
	/** Which step failed. */
	kind: Schema.Literals([
		"auth",
		"pack",
		"publish",
		"output",
		"digest",
		"executor",
		"manifest",
		"registry-override",
		"pnpm-version",
	]),
	/**
	 * The tool the step ran, when it was not npm: `"pnpm"` on every error `publishWithProvenance` raises. Absent means
	 * npm. The message names it, so a failed signed publish reads `pnpm publish failed`.
	 */
	tool: Schema.optionalKey(Schema.Literals(["npm", "pnpm"])),
	/** The package directory or tarball the step was working on. */
	subject: Schema.optionalKey(Schema.String),
	/**
	 * The registry involved, for `"auth"`, `"publish"`, `"registry-override"` and `"pnpm-version"`, with any userinfo
	 * and credential query values redacted.
	 */
	registry: Schema.optionalKey(Schema.String),
	/** The tool's exit code, when npm or pnpm ran and failed. */
	exitCode: Schema.optionalKey(Schema.Number),
	/**
	 * What npm or pnpm printed, already redacted by the runner. For `"registry-override"`, the `publishConfig` key
	 * that names a registry and, when its value is a URL, that URL with any userinfo and credential query values
	 * redacted; for `"pnpm-version"`, the version text pnpm printed.
	 */
	output: Schema.optionalKey(Schema.String),
	/** The underlying failure. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		const where = this.subject === undefined ? "" : ` for ${this.subject}`;
		const code = this.exitCode === undefined ? "" : ` (exit ${this.exitCode})`;
		const tail = this.output === undefined || this.output.trim() === "" ? "" : `:\n${this.output.trim()}`;
		switch (this.kind) {
			case "auth":
				return `Could not write ${this.tool ?? "npm"} auth for ${this.registry ?? "the registry"}${tail}`;
			case "pack":
				return `npm pack failed${where}${code}${tail}`;
			case "publish":
				return `${this.tool ?? "npm"} publish failed${where}${code}${tail}`;
			case "output":
				return `npm produced unreadable output${where}${tail}`;
			case "digest":
				return `Packed tarball could not be read for hashing${where}${tail}`;
			case "manifest":
				return `The tarball's package.json could not be read${where}`;
			case "registry-override":
				return `The tarball's publishConfig names a registry, which pnpm would publish to in place of ${this.registry ?? "the requested registry"}${where}${tail}`;
			case "pnpm-version":
				return `pnpm ${PNPM_PROVENANCE_FLOOR} or later is required to publish with provenance${where}${code}${tail}`;
			default:
				return "A pinned npm or pnpm was requested, but this project has no launcher to fetch it";
		}
	}
}
