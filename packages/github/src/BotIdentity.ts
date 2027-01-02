import * as Schema from "effect/Schema";

/**
 * Who a bot commits as.
 *
 * @remarks
 * A **pure class**, not a `GitHubApp` service member: a synchronous method on
 * the service shape would be required in every `Layer.mock` and would silently
 * degrade every partial double to a full implementation. Get one from
 * `GitHubApp.InstallationToken.botIdentity` or `GitHubApp.Identity.botIdentity`.
 *
 * @public
 */
export class BotIdentity extends Schema.Class<BotIdentity>("BotIdentity")({
	/** The git author/committer name, e.g. `"my-app[bot]"`. */
	name: Schema.String,
	/** The no-reply address GitHub attributes to that account. */
	email: Schema.String,
}) {
	/**
	 * The DCO sign-off trailer for this identity.
	 *
	 * @remarks
	 * `Signed-off-by: name <email>` — DCO 1.1's fixed casing and spacing, with
	 * only the email in angle brackets, rendered by the type that owns the
	 * data. Commits created
	 * through the Git Data API bypass `git commit -s`, so no porcelain adds
	 * the trailer, and a hand-built one that is subtly wrong fails late as a
	 * red DCO check on someone else's pull request. Whether a missing
	 * identity falls back to {@link BotIdentity.githubActions} stays the
	 * caller's policy.
	 */
	get signoff(): string {
		return `Signed-off-by: ${this.name} <${this.email}>`;
	}
}

/**
 * The identity for an app, given whatever of its identity is known.
 *
 * @public
 */
export const fromApp = (source: { readonly appSlug: string; readonly appUserId?: number | undefined }): BotIdentity => {
	const name = `${source.appSlug}[bot]`;
	return BotIdentity.make({
		name,
		email:
			source.appUserId === undefined
				? `${name}@users.noreply.github.com`
				: `${source.appUserId}+${name}@users.noreply.github.com`,
	});
};

/**
 * The well-known identity of the `github-actions` bot.
 *
 * @public
 */
export const githubActions: BotIdentity = BotIdentity.make({
	name: "github-actions[bot]",
	email: "41898282+github-actions[bot]@users.noreply.github.com",
});
