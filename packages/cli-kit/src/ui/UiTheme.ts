import type * as Cli from "@effected/cli-kit";
import type * as ColorLevel from "@effected/env/ColorLevel";
import type { ReactElement, ReactNode } from "react";
import { inkModules } from "./internal/ink.js";
import type { ScreenContextValue } from "./internal/ScreenContext.js";
import { screenContext } from "./internal/ScreenContext.js";

/**
 * The styling props of an Ink `Text` that a `Style` (from `@effected/cli-kit`) maps to.
 *
 * @public
 */
export interface InkTextProps {
	/** The foreground: a colour name or a `#rrggbb` hex. */
	readonly color?: string;
	/** Bold. */
	readonly bold?: boolean;
	/** Dim. */
	readonly dimColor?: boolean;
	/** Italic. */
	readonly italic?: boolean;
	/** Underline. */
	readonly underline?: boolean;
}

/**
 * Props of {@link Styled}.
 *
 * @public
 */
export interface StyledProps {
	/** A theme token, or an explicit style. */
	readonly token: Cli.TokenName | Cli.Style;
	/** The text. */
	readonly children?: ReactNode;
}

/**
 * The usable size of the terminal.
 *
 * @public
 */
export interface TerminalSize {
	/** The width, less one column, so a full-width line never wraps the cursor. */
	readonly columns: number;
	/** The height, less one row, so a full-height frame never scrolls. */
	readonly rows: number;
}

const OUTSIDE = "@effected/cli-kit/ui: a theme hook was used outside a screen mounted by CliUi.run or a UiProvider";

const useScreen = (): ScreenContextValue => {
	const screen = inkModules().react.useContext(screenContext());
	if (screen === undefined) throw new Error(OUTSIDE);
	return screen;
};

/**
 * The Ink `Text` props for `style` at `color`.
 *
 * @remarks
 * At `"none"` it gives no styling props at all, not even bold or dim, so a frame is escape-free by construction;
 * Ink's colour level held at 0 is the backstop. A flag set to `false` adds no prop.
 *
 * Omit `color` in an Ink tree the kit did not mount, which has no colour level of its own to pass: every prop is
 * emitted, as at any level but `"none"`, and Ink's own chalk gates what reaches the terminal.
 *
 * @param style - the resolved style
 * @param color - the stream's colour level; omitted, every prop is emitted for Ink's chalk to gate
 *
 * @public
 */
export const inkProps = (style: Cli.Style, color?: ColorLevel.ColorLevel): InkTextProps =>
	color === "none"
		? {}
		: {
				...(style.fg === undefined ? {} : { color: style.fg }),
				...(style.bold === true ? { bold: true } : {}),
				...(style.dim === true ? { dimColor: true } : {}),
				...(style.italic === true ? { italic: true } : {}),
				...(style.underline === true ? { underline: true } : {}),
			};

/**
 * The theme of the stream the mounted screen draws on.
 *
 * @remarks
 * A React hook: call it from a component rendered inside a `CliUi.run` screen or a `UiProvider`.
 *
 * @public
 */
export const useTheme = (): Cli.StreamTheme => useScreen().theme;

/**
 * The glyph set of the mounted screen, so a component draws Unicode or ASCII glyphs to match the rest of the output.
 *
 * @remarks
 * A React hook: call it from a component rendered inside a `CliUi.run` screen or a `UiProvider`.
 *
 * @public
 */
export const useGlyphs = (): Cli.GlyphSet => useScreen().glyphs;

/**
 * The Ink `Text` props for `token`, resolved through the mounted screen's theme.
 *
 * @remarks
 * The route a component takes to honour the theme: it sees a consumer's token overrides and `CliUiTest.styled`'s
 * marker palette, and gives no styling props at colour `none`. `inkProps(Token.resolve(token))` resolves against the
 * default palette and ignores the mounted theme, so under `CliUiTest.styled` it renders a raw colour where this
 * renders the token.
 *
 * A React hook: call it from a component rendered inside a `CliUi.run` screen or a `UiProvider`.
 *
 * @param token - a theme token, or an explicit style
 *
 * @public
 */
export const useStyle = (token: Cli.TokenName | Cli.Style): InkTextProps => {
	const theme = useTheme();
	return inkProps(theme.style(token), theme.color);
};

/**
 * Text painted with a theme token or style, through the mounted screen's theme.
 *
 * @remarks
 * Its children are drawn as given. The kit's widgets sanitise every string they draw from data (escapes, bidi
 * controls and invisible characters removed, line breaks folded) before handing it here; text a consumer passes to `Styled`, or to Ink's own `Text`, is the
 * consumer's to sanitise, with `Fmt.sanitize`. Ink keeps the escape sequences it is handed, so text from data drawn
 * unsanitised can paint colour at colour `none` or plant a hyperlink, and a line break in it adds a row the screen's
 * height budget did not count.
 *
 * @param props - the token or style, and the text
 *
 * @public
 */
export const Styled = (props: StyledProps): ReactElement => {
	const theme = useTheme();
	const { ink, react } = inkModules();
	return react.createElement(ink.Text, inkProps(theme.style(props.token), theme.color), props.children);
};

/** A reported size, or `fallback` when it is unknown: absent, or not positive (a pty `script` opens reports 0x0). */
const known = (reported: number | undefined, fallback: number): number =>
	reported !== undefined && reported > 0 ? reported : fallback;

/** A stream that emits `resize`, as a TTY stdout does. */
interface ResizeSource {
	on(event: "resize", listener: () => void): unknown;
	off(event: "resize", listener: () => void): unknown;
}

/** The redraws following each stream's size, and the one `resize` listener that calls them all. */
const resizeFollowers = new WeakMap<
	ResizeSource,
	{ readonly redraws: Set<() => void>; readonly onResize: () => void }
>();

/**
 * Follow `stdout`'s size with `redraw`, returning the unfollow. However many components follow one stream, it holds
 * one `resize` listener, added with the first and removed with the last: one per component passed Node's default
 * limit of 10 on any list of `DocView` rows and printed a `MaxListenersExceededWarning` into the frame.
 */
const followResize = (stdout: ResizeSource, redraw: () => void): (() => void) => {
	let entry = resizeFollowers.get(stdout);
	if (entry === undefined) {
		const redraws = new Set<() => void>();
		const onResize = (): void => {
			for (const each of redraws) each();
		};
		entry = { redraws, onResize };
		resizeFollowers.set(stdout, entry);
		stdout.on("resize", onResize);
	}
	const { redraws, onResize } = entry;
	redraws.add(redraw);
	return () => {
		redraws.delete(redraw);
		if (redraws.size === 0 && resizeFollowers.get(stdout) === entry) {
			resizeFollowers.delete(stdout);
			stdout.off("resize", onResize);
		}
	};
};

/**
 * The usable terminal size: the stdout Ink draws on, less one column and one row, re-read on every render and when
 * the terminal resizes; or, under a `UiProvider` given a `size`, that size less one column and one row.
 *
 * @remarks
 * A width or height the stream does not report, or reports as 0 (a pty that `script` opens says `0 0`), is unknown and
 * reads as 80 columns by 24 rows, so a screen never lays itself out at width 0. This is not Ink's own fallback, which
 * first asks the process's terminal (`terminal-size`: the tty, `COLUMNS`, `tput`) and only then uses 80x24; the kit
 * reads no `process` here. On a 0x0 pty with `COLUMNS=50`, Ink lays out at 50 while these rows are cut at 79.
 *
 * The override exists for Ink's `renderToString`, whose `useStdout` is the process's own stdout whatever width it
 * lays out at; without it, the kit's widgets would cut their rows to the wrong width there.
 *
 * Never feed `columns` into a `Box`'s `width`. On a resize Ink re-lays out the tree it already has and repaints
 * before React re-renders with the new size, so a width taken from this hook is one paint stale. After a shrink,
 * that stale, wider frame wraps in the narrower terminal and leaves a copy stranded above the live one. For a
 * one-column margin use `marginRight: 1`, which Ink recomputes within its own resize. Text cut to `columns` lags the
 * same paint, so give a long row Ink's `wrap: "truncate-end"` too: on a shrink Ink then clips it rather than letting
 * the terminal wrap it.
 *
 * Every component following one stdout shares a single `resize` listener on it, so a screen of many rows (a
 * `Viewport` of `DocView`s) holds one listener, not one per row.
 *
 * A React hook: call it from a component rendered inside an Ink tree; it needs no screen, but reads a `UiProvider`'s
 * size when there is one.
 *
 * @public
 */
export const useTerminalSize = (): TerminalSize => {
	const { ink, react } = inkModules();
	const { stdout } = ink.useStdout();
	const override = react.useContext(screenContext())?.size;
	const [, redraw] = react.useReducer((count: number) => count + 1, 0);
	const followsStdout = override === undefined;
	react.useEffect(() => (followsStdout ? followResize(stdout, redraw) : undefined), [stdout, followsStdout]);
	// Ink types its stdout as a plain writable stream; a TTY carries `columns` and `rows`, any other stream reads unknown.
	const reported = stdout as { readonly columns?: number; readonly rows?: number };
	const columns = override?.columns ?? reported.columns;
	const rows = override?.rows ?? reported.rows;
	return { columns: Math.max(1, known(columns, 80) - 1), rows: Math.max(1, known(rows, 24) - 1) };
};
