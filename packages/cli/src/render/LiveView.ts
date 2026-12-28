// The live frame of a run. This is the ONE module in the package that imports React or `@effected/cli-kit/ui`, and so
// Ink, and each command reaches it by dynamic import only for a person on a terminal, so an agent, CI or piped run
// loads none of them.

import type { LiveOptions } from "@effected/cli-kit/ui";
import { CliUi, DocView, useGlyphs } from "@effected/cli-kit/ui";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import type { ReactElement } from "react";
import { createElement } from "react";
import type { RunView } from "./RunView.js";
import { renderRows } from "./ViewDoc.js";

/** What the frame folds: a walk's progress, and its end, with the finished view when the walk answered. */
export type LiveEvent<Event> =
	{ readonly _tag: "Progress"; readonly event: Event } | { readonly _tag: "Ended"; readonly view?: RunView };

/** The view so far, and whether the walk is over. @internal */
export interface LiveState {
	readonly view: RunView;
	readonly settled: boolean;
}

const Frame = ({ state, frame }: { readonly state: LiveState; readonly frame: number }): ReactElement => {
	const glyphs = useGlyphs();
	const spinner = glyphs.spinner[frame % glyphs.spinner.length];
	return createElement(DocView, {
		doc: renderRows(state.view, {
			compact: false,
			glyphs,
			...(!state.settled && spinner !== undefined ? { spinner } : {}),
		}),
	});
};

/**
 * The frame's options, less the events: one value, so a test drives what the commands run.
 *
 * @remarks
 * The first progress event mounts the frame, so a walk that fails before saying anything draws nothing. `Ended`
 * settles it: every row takes its status mark, and a view the event carries replaces the folded one, so the last
 * frame is the top of the report `renderDoc` would print.
 *
 * @internal
 */
export const liveFrame = <Event>(
	initial: RunView,
	reduce: (view: RunView, event: Event) => RunView,
): Omit<LiveOptions<LiveEvent<Event>, LiveState>, "events"> => ({
	initial: { view: initial, settled: false },
	reduce: (state, event) =>
		event._tag === "Progress"
			? { view: reduce(state.view, event.event), settled: false }
			: { view: event.view ?? state.view, settled: true },
	render: (state, frame) => createElement(Frame, { state, frame }),
	isStart: (event) => event._tag === "Progress",
	isTerminal: (event) => event._tag === "Ended",
});

/**
 * Run the walk under a live frame of the view's rows: its progress feeds the rows, and its log lines write above the
 * frame.
 *
 * @remarks
 * The frame is committed before the walk's answer is handed back, whichever way it ended, so what follows prints
 * below it. A walk that answered settles the frame to `settle`'s view, which is what the caller then prints without
 * its rows; one that failed keeps the rows it reached.
 *
 * @param options - the view before any progress, how an event changes it, the walk, and the finished view of its
 *   answer
 */
export const withLiveView = <Event, A, E, R>(options: {
	readonly initial: RunView;
	readonly reduce: (view: RunView, event: Event) => RunView;
	readonly walk: (onProgress: (event: Event) => Effect.Effect<void>) => Effect.Effect<A, E, R>;
	readonly settle?: (answer: A) => RunView;
}) =>
	Effect.gen(function* () {
		const pubsub = yield* PubSub.unbounded<LiveEvent<Event>>();
		// Subscribed before anything publishes, and handed over directly, so no event is missed.
		const events = yield* PubSub.subscribe(pubsub);
		const view = yield* CliUi.live({ ...liveFrame(options.initial, options.reduce), events });
		const exit = yield* Effect.exit(
			options
				.walk((event) => Effect.asVoid(PubSub.publish(pubsub, { _tag: "Progress", event })))
				.pipe(Effect.provideService(Console.Console, view.logConsole)),
		);
		const settled = exit._tag === "Success" && options.settle !== undefined ? options.settle(exit.value) : undefined;
		yield* PubSub.publish(pubsub, { _tag: "Ended", ...(settled !== undefined ? { view: settled } : {}) });
		yield* view.close;
		return yield* exit;
	}).pipe(Effect.scoped);
