import { Schema } from "effect";
import { PNPM_PROVENANCE_FLOOR } from "./internal/pnpmFloor.js";
import { isCommandError, tail, withheldText } from "./internal/resolverOutput.js";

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
	 * What npm or pnpm printed. Never in `message`: read it here, or render it with
	 * {@link PublishError.messageWithOutput}, where you choose to. For `"registry-override"`, the `publishConfig` key
	 * that names a registry and, when its value is a URL, that URL with any userinfo and credential query values
	 * redacted; for `"pnpm-version"`, the version text pnpm printed.
	 *
	 * @remarks
	 * Treat it as unredacted. What npm printed is kept as npm wrote it. For `publishWithProvenance` alone, the literal
	 * value of the credential it was given reads `***`, and any other secret pnpm printed is still there.
	 *
	 * Absent does not mean nothing was printed. When the tool was killed by a signal or printed more than the capture
	 * limit, what it wrote is on the command error in `cause`. When `npm pack --json` printed text that does not
	 * decode, only the decoder's error is kept.
	 */
	output: Schema.optionalKey(Schema.String),
	/** The underlying failure. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	/**
	 * Names the step, the tool, the subject or registry, and the exit code. Never `output`.
	 *
	 * @remarks
	 * A message is what every log line, report and span event the error reaches renders. So what npm or pnpm printed
	 * stays on `output`, and {@link PublishError.messageWithOutput} renders its tail for a caller that wants it in its
	 * own log.
	 */
	override get message(): string {
		const where = this.subject === undefined ? "" : ` for ${this.subject}`;
		const code = this.exitCode === undefined ? "" : ` (exit ${this.exitCode})`;
		switch (this.kind) {
			case "auth":
				return `Could not write ${this.tool ?? "npm"} auth for ${this.registry ?? "the registry"}`;
			case "pack":
				return `npm pack failed${where}${code}`;
			case "publish":
				return `${this.tool ?? "npm"} publish failed${where}${code}`;
			case "output":
				return `npm produced unreadable output${where}`;
			case "digest":
				return `Packed tarball could not be read for hashing${where}`;
			case "manifest":
				return `The tarball's package.json could not be read${where}`;
			case "registry-override":
				return `The tarball's publishConfig names a registry, which pnpm would publish to in place of ${this.registry ?? "the requested registry"}${where}`;
			case "pnpm-version":
				return `pnpm ${PNPM_PROVENANCE_FLOOR} or later is required to publish with provenance${where}${code}`;
			default:
				return "A pinned npm or pnpm was requested, but this project has no launcher to fetch it";
		}
	}

	/**
	 * The `message` followed by the last 2000 characters of `output`, for a caller that writes the failure to its own
	 * log; the `message` alone when nothing was printed.
	 *
	 * @remarks
	 * With no `output`, a `cause` that is a command error (npm or pnpm was killed by a signal, or never started) is
	 * rendered in its place, with the stream it captured. Text longer than 2000 characters loses its head, and the cut
	 * is counted (`...[N chars truncated from head]...`), as `@effected/commands`' errors render theirs; `output` holds
	 * the whole. An `"output"` error for text that does not decode renders the `message` alone.
	 *
	 * It is whatever the tool wrote, not redacted (see {@link PublishError.output}), so it belongs only where the caller
	 * chose to put it. In a CI log, every secret the tool printed that the CI service does not mask is readable. Never
	 * put it in an `Effect.log*` line inside a span, which records it as a span event.
	 */
	messageWithOutput(): string {
		const text = this.output ?? (isCommandError(this.cause) ? withheldText(this.cause) : undefined);
		return text === undefined || text.trim() === "" ? this.message : `${this.message}:\n${tail(text)}`;
	}
}
