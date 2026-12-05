import type { ReactElement, ReactNode } from "react";
import { Fmt } from "../Fmt.js";
import type { Screen } from "./CliUi.js";
import { inkModules } from "./internal/ink.js";
import { lineText } from "./internal/lineText.js";
import type { PinnedFit } from "./internal/pinnedLines.js";
import { moreLine, pinnedFit } from "./internal/pinnedLines.js";
import { useScreenCancel } from "./internal/ScreenContext.js";
import { KeyHelp } from "./KeyHelp.js";
import { KeyTable, useKeys } from "./KeyTable.js";
import { Styled, useGlyphs, useTerminalSize } from "./UiTheme.js";
import type { ViewportMove, ViewportRow, ViewportState } from "./Viewport.js";
import { Viewport } from "./Viewport.js";

/**
 * One item of a {@link MultiSelect} section.
 *
 * @public
 */
export interface MultiSelectItem<A> {
	/**
	 * Identifies the item. No two items may share a key, in one section or across sections, unless their sections
	 * carry different `id`s.
	 */
	readonly key: string;
	/** What the row shows. */
	readonly label: string;
	/** What selecting it returns. */
	readonly value: A;
	/** A line shown, muted, beneath the list while this item is highlighted. */
	readonly detail?: string;
	/** Whether it starts selected. */
	readonly selected?: boolean;
}

/**
 * A titled group of items; the title is a header the cursor never stops on.
 *
 * @public
 */
export interface MultiSelectSection<A> {
	/** The header. */
	readonly title: string;
	/** The items, in order. */
	readonly items: ReadonlyArray<MultiSelectItem<A>>;
	/**
	 * A heading over this section and the sections next to it that name the same group. It is drawn once, above the
	 * first of them, with each of their titles indented under it, and it is drawn again with the section's title
	 * when both have scrolled off the top. A section with no group is drawn at the outer level.
	 */
	readonly group?: string;
	/**
	 * Scopes this section's item keys: keys must be unique among the sections that share an `id`, and all the
	 * sections with none share one scope. Give each source of rows its own `id` when two sources may use one key.
	 */
	readonly id?: string;
}

/**
 * The room a {@link MultiSelect} gives its `aside` pane, in terminal cells. The pane is clipped to it.
 *
 * @public
 */
export interface MultiSelectAsideSize {
	/** The pane's width. */
	readonly columns: number;
	/** The pane's height, in lines. */
	readonly rows: number;
}

/**
 * Where a {@link MultiSelect} is: its sections, which items are selected, the viewport over the items, and whether
 * it was submitted.
 *
 * @remarks
 * Items are numbered across sections in order, section by section; `chosen` holds those numbers.
 *
 * @public
 */
export interface MultiSelectState<A> {
	/** The sections. */
	readonly sections: ReadonlyArray<MultiSelectSection<A>>;
	/** The selected items, by their number across all sections. */
	readonly chosen: ReadonlySet<number>;
	/** The highlighted item and the window over the list; it counts items only, never headers. */
	readonly viewport: ViewportState;
	/** Whether enter was pressed. */
	readonly submitted: boolean;
}

/**
 * What a key does in a {@link MultiSelect}.
 *
 * @public
 */
export type MultiSelectAction = ViewportMove | "toggle" | "toggleSection" | "submit" | "cancel";

/**
 * Options for {@link MultiSelect.init}.
 *
 * @public
 */
export interface MultiSelectInitOptions {
	/** How many rows the list shows at most; the terminal height also limits it. 10 by default. */
	readonly height?: number;
}

/**
 * Options for {@link MultiSelect.screen}.
 *
 * @public
 */
export interface MultiSelectScreenOptions<A> {
	/** The question, shown above the list. */
	readonly message: string;
	/** The sections. */
	readonly sections: ReadonlyArray<MultiSelectSection<A>>;
	/**
	 * How many lines the list takes at most, and an `aside` with it: a number (10 by default), or `"fill"` for every
	 * line the terminal has left after the message, the detail line, the footer and the key help. Either way the
	 * terminal's height limits it, and a page (PageUp, PageDown) is the lines the list is drawn in, not this number.
	 */
	readonly height?: number | "fill";
	/**
	 * Lines pinned under the list, above the key help, drawn muted. They are not rows: the cursor never stops on
	 * one and the list never scrolls one away. Each is drawn on one line, cut to the width. They get at most a
	 * quarter of `useTerminalSize().rows`, rounded down and one line at least: that is a quarter of the terminal's
	 * height less one row, so 5 lines on a 24-row terminal. When there are more, the last of those lines is a count
	 * of the ones left out. {@link MultiSelect.footerFit} is the rule, and `onFooterDrawn` reports what was drawn.
	 */
	readonly footer?: ReadonlyArray<string>;
	/**
	 * Told how many `footer` lines the view drew and how many it left out: once when the view first draws, and again
	 * whenever a resize changes either number. The last call describes the frame the screen closed on, however it
	 * closed, so a program that must say elsewhere what the footer cut keeps the last value and reads it after
	 * `CliUi.run` returns or fails. It is called after the frame is drawn, never during a render.
	 */
	readonly onFooterDrawn?: (fit: PinnedFit) => void;
	/**
	 * A display-only pane for the highlighted item: beside the list on a terminal at least 100 columns wide, under it
	 * on a narrower one. See {@link MultiSelect.View} for the layout. It is called with the highlighted item and the
	 * room it has, on every render, and is not called while the list has no items.
	 */
	readonly aside?: (highlighted: MultiSelectItem<A>, size: MultiSelectAsideSize) => ReactNode;
}

/**
 * Props of {@link MultiSelect.View}.
 *
 * @public
 */
export interface MultiSelectViewProps<A> extends MultiSelectScreenOptions<A> {
	/** Receives the selected values, in section then item order, when enter is pressed. */
	readonly onSubmit: (values: ReadonlyArray<A>) => void;
}

/** Every item with its section's index, numbered across sections in order. */
const flatten = <A>(
	sections: ReadonlyArray<MultiSelectSection<A>>,
): ReadonlyArray<{ readonly section: number; readonly item: MultiSelectItem<A> }> =>
	sections.flatMap((section, index) => section.items.map((item) => ({ section: index, item })));

/** Throws when two items share a key within one scope: the sections of one `id`, or all the sections with none. */
const assertUniqueKeys = <A>(sections: ReadonlyArray<MultiSelectSection<A>>): void => {
	const scopes = new Map<string | undefined, Set<string>>();
	for (const section of sections) {
		const seen = scopes.get(section.id) ?? new Set<string>();
		scopes.set(section.id, seen);
		for (const item of section.items) {
			if (seen.has(item.key)) {
				const scope = section.id === undefined ? "across sections" : `among the sections of id "${section.id}"`;
				throw new Error(`@effected/cli-kit/ui: MultiSelect item keys must be unique ${scope}; "${item.key}" repeats`);
			}
			seen.add(item.key);
		}
	}
};

const init = <A>(
	sections: ReadonlyArray<MultiSelectSection<A>>,
	options: MultiSelectInitOptions = {},
): MultiSelectState<A> => {
	assertUniqueKeys(sections);
	const items = flatten(sections);
	const chosen = new Set(items.flatMap((entry, index) => (entry.item.selected === true ? [index] : [])));
	return { sections, chosen, viewport: Viewport.init(items.length, options.height ?? 10), submitted: false };
};

const step = <A>(state: MultiSelectState<A>, action: MultiSelectAction): MultiSelectState<A> => {
	const items = flatten(state.sections);
	const cursor = state.viewport.cursor;
	switch (action) {
		case "cancel":
			return state;
		case "submit":
			return { ...state, submitted: true };
		case "toggle": {
			if (items.length === 0) return state;
			const chosen = new Set(state.chosen);
			if (chosen.has(cursor)) chosen.delete(cursor);
			else chosen.add(cursor);
			return { ...state, chosen };
		}
		case "toggleSection": {
			const section = items[cursor]?.section;
			if (section === undefined) return state;
			const members = items.flatMap((entry, index) => (entry.section === section ? [index] : []));
			// Any unselected member selects the whole section; a fully selected section is cleared.
			const fill = members.some((index) => !state.chosen.has(index));
			const chosen = new Set(state.chosen);
			for (const index of members) {
				if (fill) chosen.add(index);
				else chosen.delete(index);
			}
			return { ...state, chosen };
		}
		default:
			return { ...state, viewport: Viewport.step(state.viewport, action) };
	}
};

const selected = <A>(state: MultiSelectState<A>): ReadonlyArray<A> =>
	flatten(state.sections).flatMap((entry, index) => (state.chosen.has(index) ? [entry.item.value] : []));

/** ↑/↓ shown; the page, home and end moves bound but hidden, so the line names space, a, enter and esc at 80 columns. */
const KEYS: KeyTable<MultiSelectAction> = KeyTable.make<MultiSelectAction>([
	{ keys: ["up"], action: "up", help: "move" },
	{ keys: ["down"], action: "down", help: "move" },
	{ keys: ["pageup"], action: "pageup", help: "page", hidden: true },
	{ keys: ["pagedown"], action: "pagedown", help: "page", hidden: true },
	{ keys: ["home"], action: "home", help: "top", hidden: true },
	{ keys: ["end"], action: "end", help: "bottom", hidden: true },
	{ keys: ["space"], action: "toggle", help: "toggle" },
	{ keys: [{ char: "a" }], action: "toggleSection", help: "toggle section" },
	{ keys: ["enter"], action: "submit", help: "continue" },
	{ keys: [{ char: "q" }], action: "cancel", help: "cancel" },
]);

/** How many of `total` footer lines a view draws on a terminal of `rows` usable rows: a quarter of them at most. */
const footerFit = (total: number, rows: number): PinnedFit => pinnedFit(total, Math.floor(rows / 4));

/** Lines around the list: the message above, the detail and the help line below. */
const RESERVED = 3;
/** At this many usable columns or more an aside sits beside the list; below it, under the list. */
const ASIDE_BESIDE = 100;
/** The list's share of the width when an aside sits beside it. */
const ASIDE_LIST_SHARE = 0.45;
/** The blank columns between the list and an aside beside it. */
const ASIDE_GAP = 2;
/** The fewest lines the list and an aside under it can share; with fewer the aside is left out. */
const ASIDE_STACK_MIN = 4;

/**
 * Several choices from sectioned lists: a pure reducer, its key table, a view and a ready-made screen.
 *
 * Item keys must be unique across all sections; `init` throws, and `screen` dies, on a repeat. Sections that carry
 * an `id` scope their keys to it instead.
 *
 * @remarks
 * The cursor moves over items only; section titles are headers drawn by the viewport, which keeps a scrolled-off
 * header visible, and a section's `group` heading with it. Submitting with nothing selected resolves an empty list,
 * which is a result, not a cancel.
 *
 * A section with no items is only its header, which scrolls with the list: it shows while the list is at its first
 * item when it leads, or on its last when it ends it. A line that must stay on screen goes in `footer`.
 *
 * @example
 * ```ts
 * import { CliUi, MultiSelect } from "@effected/cli-kit/ui"
 * import { Effect } from "effect"
 *
 * const pickFeatures = Effect.gen(function* () {
 * 	const features = yield* CliUi.run(
 * 		MultiSelect.screen({
 * 			message: "Which features?",
 * 			sections: [
 * 				{
 * 					title: "Tooling",
 * 					items: [
 * 						{ key: "lint", label: "Linting", value: "lint", selected: true },
 * 						{ key: "test", label: "Tests", value: "test" },
 * 					],
 * 				},
 * 			],
 * 		}),
 * 	)
 * 	return features
 * })
 * ```
 *
 * @public
 */
export class MultiSelect {
	private constructor() {}

	/**
	 * A multi-select over `sections`, each item starting as its own `selected` flag says, on the first item.
	 *
	 * @param sections - the sections
	 * @param options - the list height
	 */
	static readonly init: <A>(
		sections: ReadonlyArray<MultiSelectSection<A>>,
		options?: MultiSelectInitOptions,
	) => MultiSelectState<A> = init;

	/**
	 * Apply an action: a viewport move over the items; `"toggle"` flips the highlighted item; `"toggleSection"`
	 * selects every item of the highlighted item's section while any is unselected, and clears them all otherwise;
	 * `"submit"` marks it submitted; `"cancel"` changes nothing here, because ending the screen is the view's job.
	 *
	 * @param state - where the multi-select is
	 * @param action - the action
	 */
	static readonly step: <A>(state: MultiSelectState<A>, action: MultiSelectAction) => MultiSelectState<A> = step;

	/**
	 * The selected values, in section order and then item order, however they were toggled.
	 *
	 * @param state - where the multi-select is
	 */
	static readonly selected: <A>(state: MultiSelectState<A>) => ReadonlyArray<A> = selected;

	/**
	 * How many of `total` footer lines {@link MultiSelect.View} draws when `useTerminalSize()` reports `rows` rows, and
	 * how many it leaves out. The view cuts its footer with this function, so the two cannot disagree.
	 *
	 * @remarks
	 * The footer gets `max(1, floor(rows / 4))` lines. A footer of that many lines or fewer is drawn whole; a longer
	 * one gives its last line to a count of what is missing, so one line fewer is drawn. `rows` is the usable height,
	 * one less than the terminal's, which only a component in the tree can read: outside it, take the numbers from
	 * `onFooterDrawn` instead.
	 *
	 * @param total - how many footer lines there are
	 * @param rows - the usable terminal rows, `useTerminalSize().rows`
	 */
	static readonly footerFit: (total: number, rows: number) => PinnedFit = footerFit;

	/** The keys: ↑/↓ move (page, home and end too), space toggle, a toggle section, enter continue, q cancel. */
	static readonly keys: KeyTable<MultiSelectAction> = KEYS;

	/**
	 * Draw the multi-select: the message, the sections (each item the glyph set's `checked` or `unchecked` mark, `◉`
	 * and `◯` or `[x]` and `[ ]` under ASCII, then its label cut to the width; the highlighted one in the accent token
	 * with the arrow glyph), the highlighted item's detail, the `footer` lines, and the key help. Enter calls
	 * `onSubmit` with the selected values; `q` cancels with `"escape"`.
	 *
	 * @remarks
	 * Single-shot, like `Select.View`: the sections are read once at mount.
	 *
	 * The frame never outgrows the terminal. The list takes the lines left by the message, the detail line, the
	 * footer and the help, up to `height`, or all of them under `height: "fill"`. PageUp and PageDown move by the
	 * lines the list is drawn in, headers included, whatever `height` asked for. With an `aside`, the view owns the
	 * split of that room:
	 *
	 * - at 100 usable columns or more, the list keeps 45% of the width and the pane the rest, less a two-column gap,
	 *   and both are as tall as the list's room, however few rows the list has;
	 * - on a narrower terminal the pane is under the list: the list takes up to half the room (never more lines than
	 *   it has rows) and the pane the rest;
	 * - when that room is under four lines on a narrow terminal, the pane is left out and the list has all of it.
	 *
	 * The pane is clipped to the size it is given, and its box keeps that size however little the pane draws: the
	 * footer and the key help then stay on their rows while the highlight moves between items whose panes differ in
	 * height, at the cost of blank rows under a short pane. It is display-only: the view hands it no key, every key
	 * stays the list's, and a pane that binds keys of its own would compete with them. The highlighted item's
	 * `detail` line is drawn whether or not there is a pane, directly under the list: above a pane that is under the
	 * list, and under the row a pane beside the list shares with it. Text the pane draws from data is the pane's to
	 * sanitise, with `Fmt.sanitize`: the view cleans its own rows and nothing inside the pane.
	 *
	 * @param props - the message, the sections, and where the selection goes
	 */
	static readonly View = <A>(props: MultiSelectViewProps<A>): ReactElement => {
		const { ink, react } = inkModules();
		const glyphs = useGlyphs();
		const size = useTerminalSize();
		const { columns } = size;
		const cancel = useScreenCancel();
		const [state, setState] = react.useState(() =>
			init(props.sections, typeof props.height === "number" ? { height: props.height } : {}),
		);
		// The most lines the list and an aside may share, from the option alone: the state's own height is the page.
		const cap = props.height === "fill" ? Number.POSITIVE_INFINITY : Viewport.init(0, props.height ?? 10).height;
		// The lines the list is drawn in, written below and read by the key handler when a key arrives: a page is what
		// is on screen, not the height asked for, which a short terminal or an aside under the list does not give it.
		const drawn = react.useRef(1);
		const { onSubmit, onFooterDrawn } = props;
		// Deliberately keyed on `submitted` alone: the effect runs in the render where it flipped, whose closure
		// already holds that render's state and onSubmit.
		react.useEffect(() => {
			if (state.submitted) onSubmit(selected(state));
		}, [state.submitted]);
		useKeys(KEYS, (action) => {
			if (action === "cancel") cancel("escape");
			else
				setState((current) => step({ ...current, viewport: Viewport.resize(current.viewport, drawn.current) }, action));
		});
		const items = flatten(props.sections);
		// Rows are keyed by the item's number across sections, which is what the reducer counts in.
		const rows: Array<ViewportRow> = [];
		let number = 0;
		let group: string | undefined;
		for (const section of props.sections) {
			if (section.group !== undefined && section.group !== group)
				rows.push({ _tag: "Header", label: section.group, depth: 0 });
			group = section.group;
			rows.push({ _tag: "Header", label: section.title, depth: section.group === undefined ? 0 : 1 });
			for (let item = 0; item < section.items.length; item++) rows.push({ _tag: "Item", key: String(number++) });
		}
		const highlighted = items[state.viewport.cursor]?.item;
		const footer = footerFit(props.footer?.length ?? 0, size.rows);
		const footerLines = [
			...(props.footer ?? []).slice(0, footer.shown),
			...(footer.more > 0 ? [moreLine(footer.more)] : []),
		];
		// Reported once the frame that drew them is committed, and again only when a resize changes the numbers.
		react.useEffect(() => {
			onFooterDrawn?.(footer);
		}, [footer.shown, footer.more]);
		const reserved = RESERVED + footerLines.length;
		// The lines the list and an aside share: what Viewport.View would give the list alone.
		const room = Viewport.window(cap, size.rows, reserved);
		const layout =
			props.aside === undefined || highlighted === undefined
				? "list"
				: columns >= ASIDE_BESIDE
					? "beside"
					: room >= ASIDE_STACK_MIN
						? "below"
						: "list";
		const listLines = layout === "below" ? Math.max(1, Math.min(rows.length, Math.floor(room / 2))) : room;
		drawn.current = listLines;
		const listWidth = layout === "beside" ? Math.floor(columns * ASIDE_LIST_SHARE) : columns;
		const blank = " ".repeat(Fmt.width(glyphs.arrow));
		const ellipsis = { ellipsis: glyphs.ellipsis };
		const renderRow = (row: ViewportRow, selected: boolean): ReactElement => {
			if (row._tag === "Header")
				return react.createElement(
					Styled,
					{ token: "emphasis" },
					Fmt.truncate(`${"  ".repeat(row.depth ?? 0)}${lineText(row.label)}`, listWidth, ellipsis),
				);
			const index = Number(row.key);
			const entry = items[index];
			const text = Fmt.truncate(
				`${selected ? glyphs.arrow : blank} ${state.chosen.has(index) ? glyphs.checked : glyphs.unchecked} ${lineText(entry?.item.label ?? "")}`,
				listWidth,
				ellipsis,
			);
			return selected
				? react.createElement(Styled, { token: "accent" }, text)
				: react.createElement(ink.Text, null, text);
		};
		const list = react.createElement(Viewport.View, {
			rows,
			state: { ...state.viewport, height: listLines },
			renderRow,
			// Under the list an aside takes lines off it too: reserve all but the list's own.
			reserved: layout === "below" ? size.rows - listLines : reserved,
		});
		// Beside the list, one cell short of what the split leaves: Ink rounds the list's share of the row its own way.
		const paneSize: MultiSelectAsideSize =
			layout === "beside"
				? { columns: Math.max(1, columns - listWidth - ASIDE_GAP - 1), rows: room }
				: { columns, rows: room - listLines };
		const pane = (): ReactElement =>
			react.createElement(
				ink.Box,
				// The margin keeps the terminal's last column clear, and Ink recomputes it within its own resize.
				{
					flexDirection: "column",
					flexGrow: 1,
					height: paneSize.rows,
					overflow: "hidden",
					...(layout === "below" ? { marginRight: 1 } : {}),
				},
				highlighted === undefined ? null : props.aside?.(highlighted, paneSize),
			);
		const detail = highlighted?.detail;
		return react.createElement(
			ink.Box,
			{ flexDirection: "column" },
			react.createElement(Styled, { token: "emphasis" }, Fmt.truncate(lineText(props.message), columns, ellipsis)),
			layout === "beside"
				? react.createElement(
						ink.Box,
						{ flexDirection: "row", height: room, overflow: "hidden", marginRight: 1 },
						react.createElement(
							ink.Box,
							{
								flexDirection: "column",
								flexShrink: 0,
								width: `${ASIDE_LIST_SHARE * 100}%`,
								marginRight: ASIDE_GAP,
								overflow: "hidden",
							},
							list,
						),
						pane(),
					)
				: list,
			// The detail belongs to the highlighted row, so it stays against the list, above a pane under it.
			detail === undefined
				? null
				: react.createElement(Styled, { token: "muted" }, Fmt.truncate(lineText(detail), columns, ellipsis)),
			layout === "below" ? pane() : null,
			...footerLines.map((line, index) =>
				react.createElement(
					Styled,
					// The lines are fixed for the life of the view and may repeat, so the index is the key.
					{ token: "muted", key: `footer:${index}` },
					Fmt.truncate(lineText(line), columns, ellipsis),
				),
			),
			react.createElement(KeyHelp, { tables: [KEYS] }),
		);
	};

	/**
	 * A ready-made screen for `CliUi.run`: the multi-select, resolving with the selected values (`[]` when none are).
	 *
	 * @param options - the message, the sections, the list height, the footer lines, what hears how many of them were
	 *   drawn, and the aside pane
	 */
	static readonly screen =
		<A>(options: MultiSelectScreenOptions<A>): Screen<ReadonlyArray<A>> =>
		(control) => {
			// Checked before mounting, so a repeated key dies rather than drawing an ambiguous list.
			assertUniqueKeys(options.sections);
			return inkModules().react.createElement(MultiSelect.View<A>, { ...options, onSubmit: control.resolve });
		};
}
