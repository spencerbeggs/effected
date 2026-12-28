import * as Effect from "effect/Effect";
import type { BuildCollector, PassKind } from "./collector.js";

/** NUL, built at run time: a bundler may print a `\0` escape as a raw byte, which makes git read a bundle as binary. */
const NUL = String.fromCodePoint(0);

/**
 * Progress through one build's passes, as it happens.
 *
 * @remarks
 * `Planned` comes once, before the first pass, naming the passes each group will run. A group and pass then get one
 * `PassStarted` and one `PassDone`, however many partitions or files the pass ran over: a group's passes interleave,
 * so each ends when the group does. The meta pass runs once for every group and uses the empty string as its group.
 *
 * @public
 */
export type BundlerProgress =
	| {
			readonly _tag: "Planned";
			readonly groups: ReadonlyArray<{ readonly id: string; readonly passes: ReadonlyArray<PassKind> }>;
			readonly meta: boolean;
	  }
	| { readonly _tag: "PassStarted"; readonly group: string; readonly pass: PassKind }
	| {
			readonly _tag: "PassDone";
			readonly group: string;
			readonly pass: PassKind;
			readonly ms: number;
			readonly files: number;
			readonly bytes: number;
			readonly gzip: number;
			readonly ok: boolean;
	  };

/**
 * Runs a progress callback so that nothing it does can end the build: a failure or a defect in it is dropped.
 *
 * @internal
 */
export const safely =
	<Event>(onProgress: ((event: Event) => Effect.Effect<void>) | undefined) =>
	(event: Event): Effect.Effect<void> =>
		onProgress === undefined ? Effect.void : Effect.asVoid(Effect.exit(Effect.suspend(() => onProgress(event))));

/**
 * What the passes tell the build as they run, which the orchestrator turns into progress.
 *
 * @remarks
 * The orchestrator hands one to the `buildTargetGroups` seam, so a seam's replacement reports its passes through it.
 *
 * @public
 */
export interface PassTracking {
	/** A pass started for a group. Starting the same pass again, for another partition, reports nothing new. */
	start(group: string, pass: PassKind): Effect.Effect<void>;
	/** A pass failed for a group. */
	fail(group: string, pass: PassKind): void;
	/** Every pass of a group is over. */
	done(group: string): Effect.Effect<void>;
}

/**
 * Turns the passes' per-partition starts into one `PassStarted` and one `PassDone` per group and pass.
 *
 * @internal
 */
export class PassTracker implements PassTracking {
	// Started and not yet reported done, per group, in start order.
	private readonly open = new Map<string, Array<PassKind>>();
	private readonly failed = new Set<string>();
	private readonly emit: (event: BundlerProgress) => Effect.Effect<void>;

	constructor(
		private readonly collector: BuildCollector,
		onProgress: ((event: BundlerProgress) => Effect.Effect<void>) | undefined,
	) {
		this.emit = safely(onProgress);
	}

	/** Tells the front end what will run. */
	planned(event: Extract<BundlerProgress, { readonly _tag: "Planned" }>): Effect.Effect<void> {
		return this.emit(event);
	}

	/** A partition or file of `pass` is starting for `group`; only the first one is reported. */
	start(group: string, pass: PassKind): Effect.Effect<void> {
		return Effect.suspend(() => {
			const passes = this.open.get(group) ?? [];
			if (passes.includes(pass)) return Effect.void;
			this.open.set(group, [...passes, pass]);
			return this.emit({ _tag: "PassStarted", group, pass });
		});
	}

	/** Marks a started pass as failed, in the report and in its `PassDone`. */
	fail(group: string, pass: PassKind): void {
		this.failed.add(`${group}${NUL}${pass}`);
		this.collector.markPassFailed(group, pass);
	}

	/** Every pass `group` started and has not reported done is done. */
	done(group: string): Effect.Effect<void> {
		return Effect.suspend(() => {
			const passes = this.open.get(group) ?? [];
			this.open.delete(group);
			return Effect.forEach(
				passes,
				(pass) =>
					this.emit({
						_tag: "PassDone",
						group,
						pass,
						...this.collector.passTotals(group, pass),
						ok: !this.failed.has(`${group}${NUL}${pass}`),
					}),
				{ discard: true },
			);
		});
	}

	/** Every open pass of every group is done: the build is over, whichever way it ended. */
	doneAll(): Effect.Effect<void> {
		return Effect.suspend(() => Effect.forEach([...this.open.keys()], (group) => this.done(group), { discard: true }));
	}
}
