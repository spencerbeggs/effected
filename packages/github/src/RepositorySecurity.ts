import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { GitHubClient } from "./GitHubClient.js";
import type { GitHubError } from "./GitHubError.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed, unstubbedRead } from "./internal/unstubbed.js";
import { Repo } from "./Repo.js";

/**
 * What each setter of {@link RepositorySecurityShape} takes.
 *
 * @public
 */
export interface RepositorySecurityOptions {
	/** `true` turns the feature on, `false` off. */
	readonly enabled: boolean;
}

/**
 * Read and toggle the three repository security features that have their own
 * endpoints: Dependabot alerts, Dependabot security fixes and private
 * vulnerability reporting.
 *
 * @public
 */
export interface RepositorySecurityShape {
	/** Whether Dependabot vulnerability alerts are on. */
	readonly vulnerabilityAlerts: Effect.Effect<boolean, GitHubError, Repo>;
	/** Turn Dependabot vulnerability alerts on (`enabled: true`) or off. */
	readonly setVulnerabilityAlerts: (options: RepositorySecurityOptions) => Effect.Effect<void, GitHubError, Repo>;

	/** Whether Dependabot security pull requests are on. */
	readonly automatedSecurityFixes: Effect.Effect<boolean, GitHubError, Repo>;
	/** Turn Dependabot security pull requests on (`enabled: true`) or off. */
	readonly setAutomatedSecurityFixes: (options: RepositorySecurityOptions) => Effect.Effect<void, GitHubError, Repo>;

	/** Whether the private vulnerability reporting inbox is on. */
	readonly privateVulnerabilityReporting: Effect.Effect<boolean, GitHubError, Repo>;
	/** Turn the private vulnerability reporting inbox on (`enabled: true`) or off. */
	readonly setPrivateVulnerabilityReporting: (
		options: RepositorySecurityOptions,
	) => Effect.Effect<void, GitHubError, Repo>;
}

/** What the automated-fixes and private-reporting reads answer with. */
interface EnabledFlag {
	readonly enabled?: boolean;
}

/**
 * Read and toggle Dependabot alerts, Dependabot security fixes and private
 * vulnerability reporting.
 *
 * @remarks
 * These are **not** `security_and_analysis` fields and cannot ride along on the
 * settings `PATCH`. Each is its own pair of endpoints where **the HTTP verb is
 * the value**, which is why every setter branches on `enabled` rather than
 * sending a body.
 *
 * ## Reading them is inconsistent, and the inconsistency is GitHub's
 *
 * Preserved faithfully rather than smoothed over, because smoothing it would
 * mean inventing a behaviour for one of the three:
 *
 * | Feature | Enabled | Disabled |
 * | :--- | :--- | :--- |
 * | `vulnerability-alerts` | `204` | **`404`** |
 * | `automated-security-fixes` | `200 { enabled: true }` | `200 { enabled: false }` |
 * | `private-vulnerability-reporting` | `200 { enabled: true }` | `200 { enabled: false }` |
 *
 * So `vulnerabilityAlerts` maps `notFound` to `false` — and **only** `notFound`;
 * every other failure still fails. A 404 from the other two is a real failure
 * and stays one, which is why the mapping is not applied uniformly.
 *
 * Provide it with {@link RepositorySecurity.layer}, which needs a
 * `GitHubClient`; each member also needs a `Repo` in `R`. The three reads
 * are `Effect` values, not functions.
 *
 * @example
 * ```ts
 * import { RepositorySecurity } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const harden = Effect.gen(function* () {
 *   const security = yield* RepositorySecurity;
 *   yield* security.setVulnerabilityAlerts({ enabled: true });
 *   yield* security.setPrivateVulnerabilityReporting({ enabled: true });
 *   return yield* security.vulnerabilityAlerts; // true
 * });
 * ```
 *
 * @public
 */
export class RepositorySecurity extends Context.Service<RepositorySecurity, RepositorySecurityShape>()(
	"@effected/github/RepositorySecurity",
) {
	/**
	 * The live service, built over a `GitHubClient`.
	 *
	 * @remarks
	 * `(client) => make(client)` rather than `make`: a static initializer runs
	 * while the module body is still evaluating, so naming a `const` declared
	 * further down throws at import time with a clean typecheck.
	 */
	static readonly layer: Layer.Layer<RepositorySecurity, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<RepositorySecurityShape> = {}): RepositorySecurityShape => ({
		vulnerabilityAlerts: overrides.vulnerabilityAlerts ?? unread("vulnerabilityAlerts"),
		setVulnerabilityAlerts: overrides.setVulnerabilityAlerts ?? (() => dies("setVulnerabilityAlerts")),
		automatedSecurityFixes: overrides.automatedSecurityFixes ?? unread("automatedSecurityFixes"),
		setAutomatedSecurityFixes: overrides.setAutomatedSecurityFixes ?? (() => dies("setAutomatedSecurityFixes")),
		privateVulnerabilityReporting: overrides.privateVulnerabilityReporting ?? unread("privateVulnerabilityReporting"),
		setPrivateVulnerabilityReporting:
			overrides.setPrivateVulnerabilityReporting ?? (() => dies("setPrivateVulnerabilityReporting")),
	});

	/** {@link RepositorySecurity.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<RepositorySecurityShape> = {}): Layer.Layer<RepositorySecurity> =>
		Layer.succeed(RepositorySecurity, RepositorySecurity.makeTest(overrides));
}

const dies = unstubbed("RepositorySecurity.makeTest");
const unread = unstubbedRead("RepositorySecurity.makeTest");

const make = (client: GitHubClient["Service"]): RepositorySecurityShape => {
	const vulnerabilityAlerts = Effect.gen(function* () {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });

		return yield* client.request("GET /repos/{owner}/{repo}/vulnerability-alerts", { owner, repo }).pipe(
			Effect.as(true),
			// Disabled is reported as 404 rather than as a payload. Only `notFound`
			// is absorbed; a 403 from a mis-scoped token still fails, which is the
			// distinction a blanket `orElseSucceed(false)` would destroy.
			Effect.catchIf(
				(error) => error.kind === "notFound",
				() => Effect.succeed(false),
			),
		);
	}).pipe(SpanSeal.seal, Effect.withSpan("effected.github.RepositorySecurity.vulnerabilityAlerts"));

	const setVulnerabilityAlerts = Effect.fn("effected.github.RepositorySecurity.setVulnerabilityAlerts")(function* ({
		enabled,
	}: RepositorySecurityOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.enabled]: enabled });

		yield* enabled
			? client.request("PUT /repos/{owner}/{repo}/vulnerability-alerts", { owner, repo })
			: client.request("DELETE /repos/{owner}/{repo}/vulnerability-alerts", { owner, repo });
	}, SpanSeal.seal);

	const automatedSecurityFixes = Effect.gen(function* () {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });

		const data = yield* client.request("GET /repos/{owner}/{repo}/automated-security-fixes", { owner, repo });
		return Boolean((data as EnabledFlag).enabled);
	}).pipe(SpanSeal.seal, Effect.withSpan("effected.github.RepositorySecurity.automatedSecurityFixes"));

	const setAutomatedSecurityFixes = Effect.fn("effected.github.RepositorySecurity.setAutomatedSecurityFixes")(
		function* ({ enabled }: RepositorySecurityOptions) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.enabled]: enabled });

			yield* enabled
				? client.request("PUT /repos/{owner}/{repo}/automated-security-fixes", { owner, repo })
				: client.request("DELETE /repos/{owner}/{repo}/automated-security-fixes", { owner, repo });
		},
		SpanSeal.seal,
	);

	const privateVulnerabilityReporting = Effect.gen(function* () {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });

		const data = yield* client.request("GET /repos/{owner}/{repo}/private-vulnerability-reporting", { owner, repo });
		return Boolean((data as EnabledFlag).enabled);
	}).pipe(SpanSeal.seal, Effect.withSpan("effected.github.RepositorySecurity.privateVulnerabilityReporting"));

	const setPrivateVulnerabilityReporting = Effect.fn(
		"effected.github.RepositorySecurity.setPrivateVulnerabilityReporting",
	)(function* ({ enabled }: RepositorySecurityOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.enabled]: enabled });

		yield* enabled
			? client.request("PUT /repos/{owner}/{repo}/private-vulnerability-reporting", { owner, repo })
			: client.request("DELETE /repos/{owner}/{repo}/private-vulnerability-reporting", { owner, repo });
	}, SpanSeal.seal);

	return {
		vulnerabilityAlerts,
		setVulnerabilityAlerts,
		automatedSecurityFixes,
		setAutomatedSecurityFixes,
		privateVulnerabilityReporting,
		setPrivateVulnerabilityReporting,
	};
};
