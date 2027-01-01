// The upstream release feeds, and how raw records become domain releases.
//
// The feeds differ only in the URL and how a tag name is stripped, so each is a
// small function.

import * as SemVer from "@effected/semver/SemVer";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { GitHubReleaseFeed } from "../GitHubReleaseFeed.js";
import type { Data as NodeScheduleData } from "../NodeSchedule.js";
import { getJson } from "./http.js";
import type { GitHubReleaseFeedError } from "./httpErrors.js";
import { mapHttpFailure } from "./httpErrors.js";
import { NodeRelease } from "./nodeRelease.js";
import type { RawNodeRelease, RawRelease } from "./types.js";

const NODE_DIST_URL = "https://nodejs.org/dist/index.json";
const NODE_SCHEDULE_URL = "https://raw.githubusercontent.com/nodejs/Release/refs/heads/main/schedule.json";

/** The subset of nodejs.org's dist index this package reads. */
const NodeDistIndex = Schema.Array(
	Schema.Struct({
		version: Schema.String,
		date: Schema.String,
		// Pre-0.6.3 entries carry `npm: false`. The npm version is informational
		// and never compared, so a sentinel is better than dropping the release.
		npm: Schema.optionalKey(Schema.Union([Schema.String, Schema.Boolean])),
	}),
);

const NodeScheduleFeed = Schema.Record(
	Schema.String,
	Schema.Struct({
		start: Schema.String,
		lts: Schema.optionalKey(Schema.String),
		maintenance: Schema.optionalKey(Schema.String),
		end: Schema.String,
		codename: Schema.optionalKey(Schema.String),
	}),
);

const decodeDate = Schema.decodeUnknownEffect(Schema.DateTimeUtcFromString);

/**
 * Parse a version string, yielding `None` rather than failing.
 *
 * The feeds carry tags this package cannot and need not understand (release
 * candidates, `bun-v1.0.0-canary`, ancient `0.0.0-N` Deno tags). One of them is
 * not a reason to fail the whole load; it is a reason to skip that entry.
 */
export const tryParseSemVer = (raw: string): Effect.Effect<Option.Option<SemVer.SemVer>> =>
	SemVer.parse(raw).pipe(
		Effect.map(Option.some),
		Effect.catchTag("InvalidVersionError", () => Effect.succeed(Option.none<SemVer.SemVer>())),
	);

const tryParseDate = (raw: string): Effect.Effect<Option.Option<DateTime.Utc>> =>
	decodeDate(raw).pipe(
		Effect.map(Option.some),
		Effect.catch(() => Effect.succeed(Option.none<DateTime.Utc>())),
	);

/** Strip a leading `v` or `bun-v` from a tag name. */
export const stripTagPrefix = (tag: string): string => {
	const withoutBun = tag.startsWith("bun-") ? tag.slice(4) : tag;
	return withoutBun.startsWith("v") || withoutBun.startsWith("V") ? withoutBun.slice(1) : withoutBun;
};

// ── Node ─────────────────────────────────────────────────────────────────────

/** Fetch nodejs.org's dist index. Unauthenticated — this is not a GitHub API. */
export const fetchNodeReleases = (): Effect.Effect<
	ReadonlyArray<RawNodeRelease>,
	GitHubReleaseFeedError,
	HttpClient.HttpClient
> =>
	getJson(NODE_DIST_URL, NodeDistIndex).pipe(
		// No credential is ever sent to nodejs.org, so a rejection here is an
		// anonymous one. This is the call the old hardcoded `method: "token"`
		// mislabelled.
		Effect.mapError((failure) => mapHttpFailure(failure, "anonymous")),
		Effect.map((entries) =>
			entries.map(
				(entry): RawNodeRelease => ({
					version: entry.version.replace(/^v/, ""),
					npm: typeof entry.npm === "string" ? entry.npm : "0.0.0",
					date: entry.date,
				}),
			),
		),
	);

/** Fetch the `nodejs/Release` schedule. Also unauthenticated: raw.githubusercontent.com. */
export const fetchNodeSchedule = (): Effect.Effect<NodeScheduleData, GitHubReleaseFeedError, HttpClient.HttpClient> =>
	getJson(NODE_SCHEDULE_URL, NodeScheduleFeed).pipe(Effect.mapError((failure) => mapHttpFailure(failure, "anonymous")));

/** Build Node releases, skipping entries this package cannot parse. */
export const buildNodeReleases = (
	raw: ReadonlyArray<RawNodeRelease>,
): Effect.Effect<ReadonlyArray<NodeRelease>, SemVer.InvalidVersionError> =>
	Effect.gen(function* () {
		const releases: Array<NodeRelease> = [];
		for (const entry of raw) {
			const version = yield* tryParseSemVer(entry.version);
			const npm = yield* tryParseSemVer(entry.npm);
			const date = yield* tryParseDate(entry.date);
			if (Option.isNone(version) || Option.isNone(npm) || Option.isNone(date)) continue;
			releases.push(NodeRelease.make({ version: version.value, npm: npm.value, date: date.value }));
		}
		// Keep output identical while avoiding an intermediate Option[] + flatMap.
		return releases;
	});

// ── GitHub-hosted runtimes (Bun, Deno) ───────────────────────────────────────

/**
 * Fetch a runtime's releases from GitHub, dropping drafts and prereleases.
 *
 * Bun and Deno differ only by a repository name and a tag prefix.
 */
export const fetchGitHubReleases = (
	client: GitHubReleaseFeed["Service"],
	owner: string,
	repo: string,
): Effect.Effect<ReadonlyArray<RawRelease>, GitHubReleaseFeedError> =>
	client.listReleases(owner, repo).pipe(
		Effect.map((releases) =>
			releases
				.filter((release) => !release.draft && !release.prerelease)
				.flatMap((release): ReadonlyArray<RawRelease> => {
					const date = release.published_at;
					// A release with no publication date carries no orderable time; skip it
					// rather than inventing `new Date()`, which would make every undated
					// historical release look like it shipped today.
					if (date === null) return [];
					return [{ version: stripTagPrefix(release.tag_name), date }];
				}),
		),
	);

/** Build a release list of `{ version, date }` records, skipping unparseable entries. */
export const buildReleases = <R>(
	raw: ReadonlyArray<RawRelease>,
	make: (fields: { readonly version: SemVer.SemVer; readonly date: DateTime.Utc }) => R,
): Effect.Effect<ReadonlyArray<R>> =>
	Effect.gen(function* () {
		const releases: Array<R> = [];
		for (const entry of raw) {
			const version = yield* tryParseSemVer(entry.version);
			const date = yield* tryParseDate(entry.date);
			if (Option.isNone(version) || Option.isNone(date)) continue;
			releases.push(make({ version: version.value, date: date.value }));
		}
		// Keep output identical while avoiding an intermediate Option[] + flatMap.
		return releases;
	});
