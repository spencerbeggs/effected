// The Node.js release model, declared here because the feeds build it.
// `NodeRelease.ts` publishes it.

import * as SemVer from "@effected/semver/SemVer";
import type * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { NodeSchedule, Phase } from "../NodeSchedule.js";
import { isLtsPhase } from "../NodeSchedule.js";

/**
 * One published Node.js release: its version, bundled npm version and release date.
 *
 * An ordinary immutable value. Phase is a question you ask *with* a schedule
 * (`release.phase(schedule, now)`) rather than a property the release carries.
 *
 * @example
 * ```ts
 * import { NodeRelease, NodeSchedule } from "@effected/runtimes";
 * import { SemVer } from "@effected/semver";
 * import { DateTime, Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const schedule = yield* NodeSchedule.fromData({
 *     v20: { start: "2023-04-18", lts: "2023-10-24", end: "2026-04-30" },
 *   });
 *   const release = NodeRelease.NodeRelease.make({
 *     version: yield* SemVer.parse("20.11.0"),
 *     npm: yield* SemVer.parse("10.2.4"),
 *     date: DateTime.makeUnsafe("2024-01-09"),
 *   });
 *   return release.isLts(schedule, DateTime.makeUnsafe("2024-06-01")); // true
 * });
 * ```
 *
 * @public
 */
export class NodeRelease extends Schema.Class<NodeRelease>("NodeRelease")({
	/** The released version. */
	version: SemVer.SemVer,
	/** The npm version bundled with it. */
	npm: SemVer.SemVer,
	/** When it was published. */
	date: Schema.DateTimeUtc,
}) {
	/**
	 * This release's lifecycle phase at a point in time.
	 *
	 * The release line, not the major, is what the schedule is keyed by: `0.10`
	 * and `0.12` are separate lines with separate end dates, so asking by major
	 * alone would answer `0.12` with `0.8`'s schedule.
	 *
	 * `Option.none()` when the schedule does not cover this line, or when `now`
	 * predates the line's release.
	 */
	phase(schedule: NodeSchedule, now: DateTime.Utc): Option.Option<Phase> {
		return schedule.phaseFor(this.version, now);
	}

	/**
	 * Whether this release is in Long-Term Support at a point in time.
	 */
	isLts(schedule: NodeSchedule, now: DateTime.Utc): boolean {
		return Option.match(this.phase(schedule, now), { onNone: () => false, onSome: isLtsPhase });
	}
}
