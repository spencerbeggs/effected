// Root types are named through the package's own name, as every ui file names them; the emitted .d.ts imports the root's modules.
import type * as Cli from "@effected/cli-kit";
import type { FunctionComponent, ReactElement } from "react";
import { identity } from "../internal/displayPath.js";
import { Render } from "../Render.js";
import { fromReact, inkModules } from "./internal/ink.js";
import { screenContext } from "./internal/ScreenContext.js";
import { useTerminalSize } from "./UiTheme.js";

/**
 * Props of {@link DocView}.
 *
 * @public
 */
export interface DocViewProps {
	/** The document, or one block of it, which is drawn as a one-block document. */
	readonly doc: Cli.Document | Cli.Block;
	/**
	 * The render context. Omitted, it is built from the tree's theme (`useTheme`): its colour, its `paint` (token
	 * overrides included) and its glyphs, the width `useTerminalSize().columns`, a human audience, the run's
	 * links (see the remarks), the run's `displayPath` (the identity outside `CliRuntime.main`'s `env`), and `neutralizeWorkflowCommands` when the tree is under the GitHub Actions runner. Given,
	 * it replaces that context entirely, neutralizing included (set `neutralizeWorkflowCommands` on it when the runner
	 * reads the output), and the view needs no provider.
	 */
	readonly ctx?: Cli.RenderContext;
}

const OUTSIDE =
	"@effected/cli-kit/ui: DocView was drawn with no ctx outside a screen, a live view or a UiProvider, so it has no theme";

const unlinked: Cli.RenderContext["link"] = (_target, label) => label;

/** The context a `DocView` builds from its tree's theme: the theme's own paint, so token overrides hold. */
const contextOf = (
	theme: Cli.StreamTheme,
	width: number,
	neutralize: boolean,
	displayPath: (absolute: string) => string,
	link: Cli.RenderContext["link"],
): Cli.RenderContext => ({
	...(neutralize ? { neutralizeWorkflowCommands: true } : {}),
	width,
	audience: "human",
	color: theme.color,
	paint: theme.paint,
	glyphs: theme.glyphs,
	link,
	displayPath,
});

/** The document's lines as the kit's own renderer lays them out: plain at colour `none` with no links, else painted. */
const linesOf = (doc: Cli.Document | Cli.Block, ctx: Cli.RenderContext, linked: boolean): ReadonlyArray<string> => {
	const document: Cli.Document = Array.isArray(doc) ? doc : [doc as Cli.Block];
	// Render.plain writes no link, so a colourless terminal that has them is drawn by Render.ansi, as Doc.print does.
	const text = ctx.color === "none" && !linked ? Render.plain(document, ctx) : Render.ansi(document, ctx);
	return text === "" ? [] : text.split("\n");
};

/** The view, memoised on its props and built on the loaded React, like every kit component. */
const docView: () => FunctionComponent<DocViewProps> = fromReact((react) => {
	const View = (props: DocViewProps): ReactElement => {
		const { ink } = inkModules();
		const screen = react.useContext(screenContext());
		const { columns } = useTerminalSize();
		const given = props.ctx;
		const theme = screen?.theme;
		const neutralize = screen?.neutralizeWorkflowCommands === true;
		const displayPath = screen?.displayPath ?? identity;
		const link = screen?.link;
		if (given === undefined && theme === undefined) throw new Error(OUTSIDE);
		const ctx = react.useMemo(
			() => given ?? contextOf(theme as Cli.StreamTheme, columns, neutralize, displayPath, link ?? unlinked),
			[given, theme, columns, neutralize, displayPath, link],
		);
		const linked = given === undefined && link !== undefined;
		// Laid out once per document and context: a live view's tick redraws with the same document.
		const lines = react.useMemo(() => linesOf(props.doc, ctx, linked), [props.doc, ctx, linked]);
		return react.createElement(
			ink.Box,
			// Its own height, whatever its parent's: a parent that clips shows the first rows, never a squeezed sample.
			{ flexDirection: "column", flexShrink: 0 },
			...lines.map((line, index) =>
				// Each row is cut, never re-wrapped by Ink: the kit's renderer has already laid it out at the width. An empty
				// row is a space, which Ink keeps as a row.
				react.createElement(ink.Text, { key: index, wrap: "truncate-end" }, line === "" ? " " : line),
			),
		);
	};
	View.displayName = "CliUiDocView";
	return react.memo(View) as unknown as FunctionComponent<DocViewProps>;
});

/**
 * The kit's document IR (`Doc`) drawn as Ink rows, laid out by the kit's own renderers, so a live view and a static
 * report show a document the same way.
 *
 * @remarks
 * The document is rendered with `Render.ansi` (`Render.plain` at colour `none` with no links) at the width, and each line becomes
 * one Ink `Text` row cut with `wrap: "truncate-end"`, so Ink never re-wraps what the renderer laid out. Everything the
 * static renderers do holds: a collapsible is drawn open, an annotation is skipped, text from data is sanitised.
 *
 * Without a `ctx` the view takes its theme from the tree (a screen, a live view, or a `UiProvider`) and its width from
 * `useTerminalSize`, so it follows a resize; for an agent the theme is colourless, so the view is escape-free. A
 * link is an OSC 8 hyperlink where `Doc.print` would write one: `CliEnv.layer` (or `TerminalEnv`, `Audience` and
 * `CliLinks`) is around the mount, stdout supports hyperlinks and the audience is not an agent; otherwise it is drawn
 * as in a renderer with links off. The layout is memoised on the document's identity and the context: re-render with the same document, as a
 * live view's tick does, and the renderer does not run again; build a new document only when it changes.
 *
 * @param props - the document, and optionally the render context
 *
 * @public
 */
export const DocView = (props: DocViewProps): ReactElement => inkModules().react.createElement(docView(), props);
