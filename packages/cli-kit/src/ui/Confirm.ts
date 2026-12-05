import type { ReactElement } from "react";
import { Fmt } from "../Fmt.js";
import type { Screen } from "./CliUi.js";
import { inkModules } from "./internal/ink.js";
import { lineText } from "./internal/lineText.js";
import type { PinnedFit } from "./internal/pinnedLines.js";
import { moreLine, pinnedFit } from "./internal/pinnedLines.js";
import { useScreenCancel } from "./internal/ScreenContext.js";
import { KeyHelp } from "./KeyHelp.js";
import { KeyTable, useKeys } from "./KeyTable.js";
import { Toggle } from "./Toggle.js";
import { Styled, useGlyphs, useTerminalSize } from "./UiTheme.js";
import type { ViewportRow } from "./Viewport.js";
import { Viewport } from "./Viewport.js";

/**
 * An extra on/off row a {@link Confirm} hosts beneath its yes/no answer.
 *
 * @public
 */
export interface ConfirmToggle<K extends string> {
	/** Names the toggle in the result. */
	readonly key: K;
	/** What the row shows. */
	readonly label: string;
	/** Whether it starts on. */
	readonly value: boolean;
}

/**
 * What a {@link Confirm} resolves with: the answer, and every toggle by key.
 *
 * @public
 */
export interface ConfirmResult<K extends string> {
	/** Yes or no. */
	readonly confirmed: boolean;
	/**
	 * Each toggle's final value, by its key. Partial, because a toggle passed conditionally may be absent: read one
	 * with a fallback, `toggles.promote ?? false`.
	 */
	readonly toggles: Readonly<Partial<Record<K, boolean>>>;
}

/**
 * Where a {@link Confirm} is.
 *
 * @public
 */
export interface ConfirmState<K extends string> {
	/** The answer. */
	readonly confirmed: boolean;
	/** The highlighted row: 0 is the yes/no row, each toggle follows. */
	readonly row: number;
	/** The toggles and their current values. */
	readonly toggles: ReadonlyArray<ConfirmToggle<K>>;
	/** Whether enter was pressed. */
	readonly submitted: boolean;
}

/**
 * What a key does in a {@link Confirm}.
 *
 * @public
 */
export type ConfirmAction = "up" | "down" | "toggle" | "yes" | "no" | "flip" | "submit" | "cancel";

/**
 * Options for {@link Confirm.init}.
 *
 * @public
 */
export interface ConfirmInitOptions<K extends string> {
	/** The starting answer; no (`false`) by default. */
	readonly initial?: boolean;
	/** Extra on/off rows, with unique keys. */
	readonly toggles?: ReadonlyArray<ConfirmToggle<K>>;
}

/**
 * Options for {@link Confirm.screen}.
 *
 * @public
 */
export interface ConfirmScreenOptions<K extends string> extends ConfirmInitOptions<K> {
	/** The question. */
	readonly message: string;
	/**
	 * Lines drawn between the question and the answer row: what is being confirmed, one fact a line. Each is drawn
	 * on one line, cut to the width. They never push the answer row, the toggles or the help off screen: when they
	 * do not all fit the terminal's height, the last line shown is a count of the ones left out.
	 * {@link Confirm.detailFit} is the rule, and `onDetailDrawn` reports what was drawn.
	 */
	readonly detail?: ReadonlyArray<string>;
	/**
	 * Told how many `detail` lines the view drew and how many it left out: once when the view first draws, and again
	 * whenever a resize changes either number. The last call describes the frame the screen closed on, however it
	 * closed. It is called after the frame is drawn, never during a render.
	 */
	readonly onDetailDrawn?: (fit: PinnedFit) => void;
	/**
	 * Refuse yes until every `detail` line has been drawn; `false` by default.
	 *
	 * @remarks
	 * It changes nothing while the detail fits. When the detail is cut, it scrolls instead of ending in a count: `u`
	 * and `d` (and page up and page down) move it a page, `↑` and `↓` a line when the confirm has no toggles, and the
	 * row under it says where it is (`lines 1-5 of 30, d for more`). Until the last line has been drawn the answer
	 * is no, whatever `initial` says, the answer row says why, and `y`, `←` and `→` do nothing; no, enter and cancel
	 * work throughout, so enter then answers no. Once every line has been drawn, `initial` takes effect and yes can
	 * be chosen.
	 *
	 * Seen stays seen: a line counts once it has been drawn, so a resize that cuts the detail again after it was
	 * drawn whole, or scrolling back up, does not take yes away. A line cut at the terminal's width counts as drawn.
	 * A page is the lines in view, so paging never skips one. `onDetailDrawn` reports the window in view, with its
	 * `first` line, each time it moves.
	 */
	readonly requireDetail?: boolean;
}

/**
 * Props of {@link Confirm.View}.
 *
 * @public
 */
export interface ConfirmViewProps<K extends string> extends ConfirmScreenOptions<K> {
	/** Receives the answer and the toggles when enter is pressed. */
	readonly onSubmit: (result: ConfirmResult<K>) => void;
}

const assertUniqueKeys = <K extends string>(toggles: ReadonlyArray<ConfirmToggle<K>>): void => {
	const seen = new Set<string>();
	for (const toggle of toggles) {
		if (seen.has(toggle.key)) {
			throw new Error(`@effected/cli-kit/ui: Confirm toggle keys must be unique; "${toggle.key}" repeats`);
		}
		seen.add(toggle.key);
	}
};

const init = <K extends string>(options: ConfirmInitOptions<K> = {}): ConfirmState<K> => {
	const toggles = options.toggles ?? [];
	assertUniqueKeys(toggles);
	return { confirmed: options.initial ?? false, row: 0, toggles, submitted: false };
};

const step = <K extends string>(state: ConfirmState<K>, action: ConfirmAction): ConfirmState<K> => {
	switch (action) {
		case "up":
			return { ...state, row: Math.max(0, state.row - 1) };
		case "down":
			return { ...state, row: Math.min(state.toggles.length, state.row + 1) };
		case "toggle":
			// Space flips only a toggle row; on the yes/no row it changes nothing.
			return state.row === 0
				? state
				: {
						...state,
						toggles: state.toggles.map((toggle, index) =>
							index === state.row - 1 ? { ...toggle, value: !toggle.value } : toggle,
						),
					};
		case "yes":
			return { ...state, confirmed: true };
		case "no":
			return { ...state, confirmed: false };
		case "flip":
			return { ...state, confirmed: !state.confirmed };
		case "submit":
			return { ...state, submitted: true };
		case "cancel":
			return state;
	}
};

const result = <K extends string>(state: ConfirmState<K>): ConfirmResult<K> => ({
	confirmed: state.confirmed,
	toggles: Object.fromEntries(state.toggles.map((toggle) => [toggle.key, toggle.value])) as Partial<Record<K, boolean>>,
});

/** The bindings; with no toggles the row and toggle keys stay bound (they do nothing) but leave the help line. */
const bindings = (toggles: boolean): KeyTable<ConfirmAction> =>
	KeyTable.make<ConfirmAction>([
		{ keys: [{ char: "y" }], action: "yes", help: "yes" },
		{ keys: [{ char: "n" }], action: "no", help: "no" },
		{ keys: ["left"], action: "flip", help: "flip" },
		{ keys: ["right"], action: "flip", help: "flip" },
		{ keys: ["up"], action: "up", help: "row", hidden: !toggles },
		{ keys: ["down"], action: "down", help: "row", hidden: !toggles },
		{ keys: ["space"], action: "toggle", help: "toggle", hidden: !toggles },
		{ keys: ["enter"], action: "submit", help: "submit" },
		{ keys: [{ char: "q" }], action: "cancel", help: "cancel" },
	]);

const KEYS = bindings(true);
const ANSWER_KEYS = bindings(false);

/** A move of a scrolling detail: a line or a page, up or down. */
type DetailMove = "detailLineUp" | "detailLineDown" | "detailPageUp" | "detailPageDown";

/**
 * The bindings while a required detail scrolls. The detail keys lead and the cancel key ends the line, so a cut help
 * line loses flip and row first. With no toggles the arrows move the detail a line; with toggles they move the row.
 * Page up and page down are bound but hidden, as in `Select`: a terminal may keep them for its own scrollback.
 */
const scrollBindings = (toggles: boolean): KeyTable<ConfirmAction | DetailMove> =>
	KeyTable.make<ConfirmAction | DetailMove>([
		...(toggles
			? []
			: ([
					{ keys: ["up"], action: "detailLineUp", help: "detail" },
					{ keys: ["down"], action: "detailLineDown", help: "detail" },
				] as const)),
		{ keys: [{ char: "u" }], action: "detailPageUp", help: "detail" },
		{ keys: [{ char: "d" }], action: "detailPageDown", help: "detail" },
		{ keys: ["pageup"], action: "detailPageUp", help: "detail", hidden: true },
		{ keys: ["pagedown"], action: "detailPageDown", help: "detail", hidden: true },
		{ keys: [{ char: "y" }], action: "yes", help: "yes" },
		{ keys: [{ char: "n" }], action: "no", help: "no" },
		{ keys: ["enter"], action: "submit", help: "submit" },
		...(toggles
			? ([
					{ keys: ["space"], action: "toggle", help: "toggle" },
					{ keys: ["up"], action: "up", help: "row" },
					{ keys: ["down"], action: "down", help: "row" },
				] as const)
			: []),
		{ keys: ["left"], action: "flip", help: "flip" },
		{ keys: ["right"], action: "flip", help: "flip" },
		{ keys: [{ char: "q" }], action: "cancel", help: "cancel" },
	]);

const SCROLL_KEYS = scrollBindings(true);
const SCROLL_ANSWER_KEYS = scrollBindings(false);

/** The lines around the toggle rows: the question, the answer row and the help line. */
const RESERVED = 3;
/** The toggle rows the detail lines always leave room for, when there are that many toggles. */
const TOGGLE_FLOOR = 3;

/** How many of `total` detail lines fit a terminal of `rows` usable rows, beside `toggles` toggle rows. */
const detailFit = (total: number, rows: number, toggles = 0): PinnedFit =>
	pinnedFit(total, rows - RESERVED - Math.min(Math.max(0, toggles), TOGGLE_FLOOR));

/** The detail a view draws: how many lines, whether they scroll, and how many there are. */
interface DetailWindow {
	/** The lines in view. */
	readonly window: number;
	/** Whether the detail is required and cut, and so scrolls. */
	readonly scrolls: boolean;
	/** Every detail line. */
	readonly total: number;
	/** Whether yes waits for every line to be drawn. */
	readonly required: boolean;
}

/**
 * The window of a detail: the pinned fit, and for a required detail that is cut, the same rows as a scrolling
 * window of one line at least (a window of none could never show the last line).
 */
const detailWindow = (total: number, rows: number, toggles: number, required: boolean): DetailWindow => {
	const fit = detailFit(total, rows, toggles);
	const scrolls = required && fit.more > 0;
	return { window: scrolls ? Math.max(1, fit.shown) : fit.shown, scrolls, total, required };
};

/** What a view keeps: the confirm, the first detail line in view, and how many detail lines have been drawn. */
interface ViewState<K extends string> {
	readonly confirm: ConfirmState<K>;
	readonly offset: number;
	readonly seen: number;
}

/** The first line in view, kept inside the detail: 0 when it does not scroll. */
const offsetIn = (offset: number, detail: DetailWindow): number =>
	detail.scrolls ? Math.min(Math.max(0, offset), detail.total - detail.window) : 0;

/** How many detail lines have been drawn, the ones in view at `offset` counted: all of them when nothing is cut. */
const seenAt = (seen: number, offset: number, detail: DetailWindow): number =>
	detail.scrolls ? Math.max(seen, offsetIn(offset, detail) + detail.window) : detail.total;

/**
 * Apply one key to a view's state, given the detail as it is drawn now. What is in view counts as seen before the
 * key is read, so several keys of one read are each judged against the lines the ones before them brought up.
 */
const advance = <K extends string>(
	state: ViewState<K>,
	action: ConfirmAction | DetailMove,
	detail: DetailWindow,
): ViewState<K> => {
	const offset = offsetIn(state.offset, detail);
	const seen = seenAt(state.seen, offset, detail);
	const at = { ...state, offset, seen };
	switch (action) {
		case "detailLineUp":
		case "detailLineDown":
		case "detailPageUp":
		case "detailPageDown": {
			const size = action === "detailLineUp" || action === "detailLineDown" ? 1 : detail.window;
			const next = offsetIn(offset + (action === "detailLineUp" || action === "detailPageUp" ? -size : size), detail);
			return { ...at, offset: next, seen: seenAt(seen, next, detail) };
		}
		case "yes":
		case "flip":
			// Yes is not on offer until every line has been drawn.
			return detail.required && seen < detail.total ? at : { ...at, confirm: step(state.confirm, action) };
		default:
			return { ...at, confirm: step(state.confirm, action) };
	}
};

/**
 * A yes/no question, optionally with extra on/off rows beneath it: a pure reducer, its key table, a view and a
 * ready-made screen.
 *
 * @remarks
 * The rows are the yes/no row first, then each toggle. `y` and `n` set the answer and `←`/`→` flip it, from any
 * row; `↑`/`↓` move between rows; space flips the highlighted toggle and does nothing on the yes/no row; enter
 * submits; `q` cancels with `"escape"`. Toggle keys must be unique; `init` throws, and `screen` dies, on a repeat.
 * With no toggles, the help line leaves out the row and toggle keys. Toggles that do not fit the terminal scroll
 * in a window under the answer row, so the question, the answer and the help line stay on screen. `detail` lines
 * sit between the question and the answer row and do not scroll: they take the lines the terminal has left after
 * the question, the answer row, the help line and one row for each toggle (three at most), and when there are more of them the last
 * of those lines says how many are not shown. With `requireDetail`, a detail that is cut scrolls instead (`u` and
 * `d` a page, `↑` and `↓` a line when there are no toggles), the line under it says which lines are in view, and yes
 * is refused until every line has been drawn: a person cannot confirm what the screen never showed. No is always
 * available.
 * The answer starts as no unless `initial` says otherwise, and `←`/`→` flip it whichever row is highlighted.
 *
 * A toggle passed conditionally is absent from the result when it was left out, so read it back with a fallback:
 *
 * ```ts
 * import { CliUi, Confirm } from "@effected/cli-kit/ui"
 * import { Effect } from "effect"
 *
 * const publish = (drafts: number) =>
 *   Effect.gen(function* () {
 *     const { confirmed, toggles } = yield* CliUi.run(
 *       Confirm.screen({
 *         message: "Publish the release?",
 *         toggles: drafts > 0 ? [{ key: "promote", label: `promote ${drafts} drafts to stable`, value: true }] : [],
 *       }),
 *     )
 *     const promote = toggles.promote ?? false
 *     return { confirmed, promote }
 *   })
 * ```
 *
 * @public
 */
export class Confirm {
	private constructor() {}

	/**
	 * A confirm with its answer (no by default) and toggles, on the yes/no row.
	 *
	 * @param options - the starting answer and the toggles
	 */
	static readonly init: <K extends string>(options?: ConfirmInitOptions<K>) => ConfirmState<K> = init;

	/**
	 * Apply an action (see the class remarks for what each key does).
	 *
	 * @param state - where the confirm is
	 * @param action - the action
	 */
	static readonly step: <K extends string>(state: ConfirmState<K>, action: ConfirmAction) => ConfirmState<K> = step;

	/**
	 * The answer and every toggle's value by key.
	 *
	 * @param state - where the confirm is
	 */
	static readonly result: <K extends string>(state: ConfirmState<K>) => ConfirmResult<K> = result;

	/**
	 * How many of `total` detail lines {@link Confirm.View} draws when `useTerminalSize()` reports `rows` rows, and how
	 * many it leaves out. The view cuts its detail with this function, so the two cannot disagree.
	 *
	 * @remarks
	 * The detail gets the rows left after the question, the answer row, the help line and one row for each toggle
	 * the screen has (three at most, none when it has no toggles),
	 * one line at least. A detail of that many lines or fewer is drawn whole; a longer one gives its last line to a
	 * count of what is missing, so one line fewer is drawn. `rows` is the usable height, one less than the
	 * terminal's, which only a component in the tree can read: outside it, take the numbers from `onDetailDrawn`.
	 *
	 * With `requireDetail`, a detail this function cuts is drawn as a scrolling window of `shown` lines instead (one
	 * line at least, where `shown` is 0), over the position line in place of the count.
	 *
	 * @param total - how many detail lines there are
	 * @param rows - the usable terminal rows, `useTerminalSize().rows`
	 * @param toggles - how many toggles the confirm has; 0 by default
	 */
	static readonly detailFit: (total: number, rows: number, toggles?: number) => PinnedFit = detailFit;

	/**
	 * The keys: y yes, n no, ←/→ flip, ↑/↓ row, space toggle, enter submit, q cancel (the view hides row and toggle
	 * from its help when there are no toggles). While a `requireDetail` detail scrolls, the view reads a table of its
	 * own that adds the detail keys.
	 */
	static readonly keys: KeyTable<ConfirmAction> = KEYS;

	/**
	 * Draw the confirm: the question, the `detail` lines, the answer row (`[Yes]  No` or ` Yes  [No]`, the chosen
	 * answer in brackets so it shows without colour, and in the accent token), a {@link Toggle} row per toggle, and the
	 * key help.
	 *
	 * @remarks
	 * Single-shot, like `Select.View`: the options are read once at mount. With `requireDetail` and a detail that is
	 * cut, the detail scrolls, the line under it reads `lines 1-5 of 30, d for more`, and until every line has been
	 * drawn the answer row reads ` Yes  [No]  yes after line 30 is shown` with its `Yes` muted.
	 *
	 * @param props - the question, the detail lines, the starting answer, the toggles and where the result goes
	 */
	static readonly View = <K extends string>(props: ConfirmViewProps<K>): ReactElement => {
		const { ink, react } = inkModules();
		const glyphs = useGlyphs();
		const { columns, rows } = useTerminalSize();
		const cancel = useScreenCancel();
		const [view, setView] = react.useState(
			(): ViewState<K> => ({
				confirm: init<K>({
					...(props.initial === undefined ? {} : { initial: props.initial }),
					...(props.toggles === undefined ? {} : { toggles: props.toggles }),
				}),
				offset: 0,
				seen: 0,
			}),
		);
		const state = view.confirm;
		const { onSubmit, onDetailDrawn } = props;
		const total = props.detail?.length ?? 0;
		const detail = detailWindow(total, rows, state.toggles.length, props.requireDetail === true);
		const offset = offsetIn(view.offset, detail);
		const seen = seenAt(view.seen, offset, detail);
		// Yes waits for every detail line to have been drawn; until then the answer is no, whatever the state holds.
		const locked = detail.required && seen < total;
		const confirmed = state.confirmed && !locked;
		// A key handler reads the detail as the last frame drew it: the window changes only with a resize, which draws.
		const drawn = react.useRef(detail);
		drawn.current = detail;
		// Deliberately keyed on `submitted` alone: the effect runs in the render where it flipped, whose closure
		// already holds that render's state and onSubmit.
		react.useEffect(() => {
			if (state.submitted) onSubmit(result({ ...state, confirmed }));
		}, [state.submitted]);
		// What a resize showed is kept, so a detail drawn whole stays seen when a later resize cuts it again.
		react.useEffect(() => {
			if (detail.required) setView((current) => (current.seen >= seen ? current : { ...current, seen }));
		}, [seen]);
		const keys = detail.scrolls
			? state.toggles.length === 0
				? SCROLL_ANSWER_KEYS
				: SCROLL_KEYS
			: state.toggles.length === 0
				? ANSWER_KEYS
				: KEYS;
		useKeys<ConfirmAction | DetailMove>(keys, (action) => {
			if (action === "cancel") cancel("escape");
			else setView((current) => advance(current, action, drawn.current));
		});
		const toggleRows: ReadonlyArray<ViewportRow> = state.toggles.map((toggle) => ({ _tag: "Item", key: toggle.key }));
		const numberOf = new Map(state.toggles.map((toggle, index) => [toggle.key as string, index]));
		const ellipsis = { ellipsis: glyphs.ellipsis };
		const lead = state.row === 0 ? glyphs.arrow : " ".repeat(Fmt.width(glyphs.arrow));
		const more = total - detail.window;
		const detailLines = (props.detail ?? []).slice(offset, offset + detail.window);
		// Reported once the frame that drew them is committed, and again only when a resize or a scroll changes them.
		react.useEffect(() => {
			onDetailDrawn?.({ shown: detail.window, more, ...(detail.scrolls ? { first: offset } : {}) });
		}, [detail.window, more, detail.scrolls ? offset : -1]);
		const below = total - offset - detail.window;
		const under = detail.scrolls
			? `lines ${offset + 1}-${offset + detail.window} of ${total}${below > 0 ? ", d for more" : ""}`
			: moreLine(more);
		// Why yes is refused, in the cells the answer row has left after `→  Yes  [No]`.
		const reason = `  yes after line ${total} is shown`;
		const reasonRoom = Math.max(0, columns - Fmt.width(`${lead}  Yes  [No]`));
		const answer = (label: string, chosen: boolean): ReactElement =>
			chosen
				? react.createElement(Styled, { token: "accent" }, `[${label}]`)
				: react.createElement(ink.Text, null, ` ${label} `);
		return react.createElement(
			ink.Box,
			{ flexDirection: "column" },
			react.createElement(Styled, { token: "emphasis" }, Fmt.truncate(lineText(props.message), columns, ellipsis)),
			// The lines are fixed for the life of the view and may repeat, so the index is the key.
			...detailLines.map((line, index) =>
				react.createElement(
					ink.Text,
					{ key: `detail:${offset + index}` },
					Fmt.truncate(lineText(line), columns, ellipsis),
				),
			),
			more === 0 ? null : react.createElement(Styled, { token: "muted" }, Fmt.truncate(under, columns, ellipsis)),
			locked
				? // Yes is drawn muted and the row says why, cut at the width so it stays one line.
					react.createElement(
						ink.Text,
						{ wrap: "truncate-end" },
						`${lead} `,
						react.createElement(Styled, { token: "muted" }, " Yes "),
						" ",
						answer("No", true),
						react.createElement(Styled, { token: "muted" }, Fmt.truncate(reason, reasonRoom, ellipsis)),
					)
				: react.createElement(ink.Text, null, `${lead} `, answer("Yes", confirmed), " ", answer("No", !confirmed)),
			state.toggles.length === 0
				? null
				: react.createElement(Viewport.View, {
						rows: toggleRows,
						// A fresh state each render is safe: the window's position is not in this state but in Viewport.View's
						// own sticky ref, which starts where the window last started and moves only as far as the cursor
						// needs. This state carries only the cursor and the counts, both derived from Confirm's own row.
						state: Viewport.init(state.toggles.length, state.toggles.length, Math.max(0, state.row - 1)),
						reserved: RESERVED + detail.window + (more === 0 ? 0 : 1),
						renderRow: (row: ViewportRow) => {
							const index = row._tag === "Item" ? (numberOf.get(row.key) ?? 0) : 0;
							const toggle = state.toggles[index];
							return react.createElement(Toggle.View, {
								label: toggle?.label ?? "",
								value: toggle?.value ?? false,
								highlighted: state.row === index + 1,
							});
						},
					}),
			react.createElement(KeyHelp, { tables: [keys] }),
		);
	};

	/**
	 * A ready-made screen for `CliUi.run`: the confirm, resolving with the answer and the toggles.
	 *
	 * @param options - the question, the detail lines, what hears how many of them were drawn, whether yes waits
	 *   for all of them, the starting answer and the toggles
	 */
	static readonly screen =
		<K extends string>(options: ConfirmScreenOptions<K>): Screen<ConfirmResult<K>> =>
		(control) => {
			// Checked before mounting, so a repeated toggle key dies rather than drawing an ambiguous screen.
			assertUniqueKeys(options.toggles ?? []);
			return inkModules().react.createElement(Confirm.View<K>, { ...options, onSubmit: control.resolve });
		};
}
