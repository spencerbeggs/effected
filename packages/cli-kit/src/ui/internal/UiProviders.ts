import type * as Cli from "@effected/cli-kit";
import * as Audience from "@effected/env/Audience";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { ReactElement, ReactNode } from "react";
import { CliLinks } from "../../CliLinks.js";
import { underGithubActions } from "../../internal/autoFormat.js";
import type { DisplayPath } from "../../internal/displayPath.js";
import { CurrentDisplayPath } from "../../internal/displayPath.js";
import { inkModules } from "./ink.js";
import type { ScreenContextValue } from "./ScreenContext.js";
import { screenContext } from "./ScreenContext.js";

/**
 * Wrap `children` in the kit's providers: the theme, the glyph set, the optional size override, and a screen's cancel
 * and defect route when it has them.
 *
 * @remarks
 * The one place a kit tree's context is built, for `CliUi.run`'s screens, a live view and the public `UiProvider`,
 * so every kit hook reads the same value under each.
 *
 * @internal
 */
export const uiProviders = (value: ScreenContextValue, children: ReactNode): ReactElement =>
	inkModules().react.createElement(screenContext().Provider, { value, children });

/**
 * What every tree the kit mounts (a screen, a live view, `CliUi.context`'s value) shares.
 *
 * @internal
 */
export interface TreeBase {
	readonly theme: Cli.StreamTheme;
	readonly glyphs: Cli.GlyphSet;
	readonly neutralizeWorkflowCommands?: boolean;
	readonly displayPath: DisplayPath;
	readonly link?: Cli.RenderContext["link"];
}

/**
 * The base of a kit tree drawn with `theme`: its glyphs, `neutralizeWorkflowCommands` under the GitHub Actions
 * runner, the run's path display, and its links when the environment has a terminal, an audience and `CliLinks`. Those
 * are read if present, so they stay out of the requirements. Read once per mount, so a screen, a live view and
 * `CliUi.context` agree.
 *
 * @internal
 */
export const treeBase = (theme: Cli.StreamTheme): Effect.Effect<TreeBase> =>
	Effect.gen(function* () {
		const neutralize = yield* underGithubActions;
		const environment = Option.all({
			terminal: yield* Effect.serviceOption(TerminalEnv.TerminalEnv),
			audience: yield* Effect.serviceOption(Audience.Audience),
			links: yield* Effect.serviceOption(CliLinks),
		});
		return {
			theme,
			glyphs: theme.glyphs,
			...(neutralize ? { neutralizeWorkflowCommands: true } : {}),
			displayPath: yield* CurrentDisplayPath,
			...(Option.isSome(environment) &&
			environment.value.terminal.stdout.hyperlinks &&
			environment.value.audience.kind !== "agent"
				? {
						// A tree draws on stdout, so stdout's support decides. Absent, not a no-op: its presence says links are on.
						link: CliLinks.linker({
							links: environment.value.links,
							hyperlinks: true,
							audience: environment.value.audience.kind,
						}),
					}
				: {}),
		};
	});
