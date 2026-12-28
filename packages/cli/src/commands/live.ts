// The one door to the live frame. `../render/LiveView.js` imports Ink and React, so it is imported here, dynamically,
// and only for a run a person is watching.

import * as Effect from "effect/Effect";
import type { RunView } from "../render/RunView.js";

/** A walk, and the view its progress draws. */
export interface LiveWalk<Event, A, E, R> {
	/** The view before the walk has said anything. */
	readonly initial: RunView;
	/** The view after one progress event. */
	readonly reduce: (view: RunView, event: Event) => RunView;
	/** The run, given where to send its progress. */
	readonly walk: (onProgress: (event: Event) => Effect.Effect<void>) => Effect.Effect<A, E, R>;
	/** The finished view of the walk's answer, which the frame settles to. */
	readonly settle: (answer: A) => RunView;
	/** What a run with no frame does with a progress event; nothing by default. */
	readonly unwatched?: (event: Event) => Effect.Effect<void>;
}

/**
 * Run the walk, under a live frame when `live`.
 *
 * @remarks
 * With a frame, the caller prints the finished view without its rows (`emit`'s `rows: false`): the settled frame is
 * the top of the report. Without one, neither Ink nor React is loaded.
 *
 * @param live - whether a person is watching a terminal: the resolved output's `live`, and not a watch's rebuild
 * @param options - the walk and its view
 */
export const runLive = <Event, A, E, R>(live: boolean, options: LiveWalk<Event, A, E, R>) =>
	live
		? Effect.flatMap(
				Effect.promise(() => import("../render/LiveView.js")),
				({ withLiveView }) => withLiveView(options),
			)
		: options.walk(options.unwatched ?? (() => Effect.void));
