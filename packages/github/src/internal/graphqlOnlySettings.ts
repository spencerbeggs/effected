/**
 * Settings written through the GraphQL `updateRepository` mutation, mapped
 * from snake_case keys to camelCase GraphQL input fields.
 *
 * @remarks
 * `applySettings` checks this map **first**, so a key here always goes
 * through GraphQL, even when the REST patch also declares it.
 * `has_sponsorships` and `has_discussions` are GraphQL-only: the
 * `PATCH /repos/{owner}/{repo}` route accepts neither, and `has_discussions`
 * is the treacherous one — the REST **read** returns it, so routing its write
 * to the PATCH looks symmetric, but the PATCH silently ignores unknown body
 * fields and answers 200, so the write would look applied while the
 * repository never changed. `has_pull_requests` is in the REST patch's body
 * too; GraphQL is preferred for it so the three toggles travel together.
 * Setting any of these forces a second round trip to learn the repository's
 * node id.
 *
 * @public
 */
export const GRAPHQL_ONLY_SETTINGS: Readonly<Record<string, string>> = {
	has_sponsorships: "hasSponsorshipsEnabled",
	has_pull_requests: "hasPullRequestsEnabled",
	has_discussions: "hasDiscussionsEnabled",
};
