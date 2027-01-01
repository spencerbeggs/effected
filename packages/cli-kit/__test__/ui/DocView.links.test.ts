// A DocView in a live frame links a path when stdout supports hyperlinks, as Doc.print does.
import { assert, describe, it } from "@effect/vitest";
import * as Audience from "@effected/env/Audience";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import { Effect, Layer, Option, PubSub } from "effect";
import type { ReactElement } from "react";
import { createElement } from "react";
import type { Document } from "../../src/index.js";
import { CliLinks, CliTheme, Doc, Render } from "../../src/index.js";
import { inkModules } from "../../src/ui/internal/ink.js";
import { screenContext } from "../../src/ui/internal/ScreenContext.js";
import { makeFakeStreams } from "../../src/ui/testing/fakeStreams.js";
import { screenAfter } from "../../src/ui/testing/terminalModel.js";
import { CliUi, DocView, UiProvider } from "../../src/ui.js";
import type { Ev } from "../helpers/live.js";
import { ESC, End, Start, liveOn, optionsOf } from "../helpers/live.js";

const OPEN = `${ESC}]8;;file:///repo/a.ts`;
const CLOSE = `${ESC}]8;;${ESC}\\`;
const linked: Document = [Doc.paragraph(Doc.link({ file: "/repo/a.ts" }, "a.ts", { suffix: false }))];

const environment = (options: { readonly hyperlinks: boolean; readonly audience: "human" | "agent" }) => {
	const stream = {
		isTerminal: true,
		color: "truecolor",
		hyperlinks: options.hyperlinks,
		columns: Option.some(80),
	} as const;
	return Layer.mergeAll(
		TerminalEnv.layerTest({ stdinIsTerminal: true, stdout: stream, stderr: stream }),
		Audience.layerTest(options.audience),
	);
};
const capable = environment({ hyperlinks: true, audience: "human" });
const withLinks = Layer.merge(capable, CliLinks.layerTest("file"));

const drawn = (tree: () => ReactElement, columns = 60, color: "none" | "truecolor" = "truecolor") =>
	Effect.gen(function* () {
		const fake = makeFakeStreams({ columns, rows: 20 });
		const pubsub = yield* PubSub.unbounded<Ev>();
		const subscription = yield* PubSub.subscribe(pubsub);
		const handle = yield* liveOn(fake, optionsOf(subscription, { render: tree }), { color });
		yield* PubSub.publishAll(pubsub, [Start, End]);
		yield* handle.close.pipe(Effect.timeout("2 seconds"));
		return fake.stdout();
	}).pipe(Effect.scoped);

const view = () => createElement(DocView, { doc: linked });

describe("DocView follows the terminal's link support", () => {
	it.live("a live frame links a path when stdout supports hyperlinks", () =>
		Effect.gen(function* () {
			const raw = yield* drawn(view);
			assert.include(raw, OPEN);
			assert.include(raw, CLOSE);
		}).pipe(Effect.provide(withLinks)),
	);

	it.live("at colour none a link is still a link, as Doc.print writes it", () =>
		Effect.gen(function* () {
			const raw = yield* drawn(view, 60, "none");
			assert.include(raw, OPEN);
			assert.notInclude(raw, `${ESC}[3`, "control: no colour");
		}).pipe(Effect.provide(withLinks)),
	);

	it.live("a terminal without hyperlinks gets the label and no OSC 8", () =>
		Effect.gen(function* () {
			const raw = yield* drawn(view);
			assert.include(raw, "a.ts");
			assert.notInclude(raw, `${ESC}]8;`);
		}).pipe(
			Effect.provide(Layer.merge(environment({ hyperlinks: false, audience: "human" }), CliLinks.layerTest("file"))),
		),
	);

	it.live("an agent gets the label and no OSC 8", () =>
		Effect.gen(function* () {
			const raw = yield* drawn(view);
			assert.include(raw, "a.ts");
			assert.notInclude(raw, `${ESC}]8;`);
		}).pipe(
			Effect.provide(Layer.merge(environment({ hyperlinks: true, audience: "agent" }), CliLinks.layerTest("file"))),
		),
	);

	it.live("with no CliLinks in the environment there is no OSC 8", () =>
		Effect.gen(function* () {
			const raw = yield* drawn(view);
			assert.include(raw, "a.ts");
			assert.notInclude(raw, `${ESC}]8;`);
		}).pipe(Effect.provide(capable)),
	);

	it.live("a linked row cut at the width closes its link, and the next row is its own", () =>
		Effect.gen(function* () {
			const link = Doc.link({ file: "/repo/a.ts" }, "x".repeat(100), { suffix: false });
			const doc = [Doc.lines([[link], ["next row"]], { wrap: false })];
			const raw = yield* drawn(() => createElement(DocView, { doc }), 40);
			const rows = raw.split("\n").filter((row) => row.includes(OPEN));
			assert.isAbove(rows.length, 0, "control: a row was linked");
			for (const row of rows) {
				// Ink may end a sequence with BEL rather than ST; either way an empty target closes the link.
				const closed = Math.max(row.lastIndexOf(CLOSE), row.lastIndexOf(`${ESC}]8;;\u0007`));
				assert.isAbove(closed, row.lastIndexOf(OPEN), JSON.stringify(row));
			}
			const screen = screenAfter(raw).filter((row) => row.trim() !== "");
			assert.strictEqual(screen.length, 2, screen.join("|"));
			assert.strictEqual(screen[1]?.trimEnd(), "next row");
		}).pipe(Effect.provide(withLinks)),
	);

	it.live("an explicit ctx still wins", () =>
		Effect.gen(function* () {
			const ctx = Render.contextOf({ audience: "human", width: 40 });
			const raw = yield* drawn(() => createElement(DocView, { doc: linked, ctx }));
			assert.include(raw, "a.ts");
			assert.notInclude(raw, `${ESC}]8;`);
		}).pipe(Effect.provide(withLinks)),
	);

	it.effect("CliUi.context carries the link to a tree the kit did not mount", () =>
		Effect.gen(function* () {
			const value = yield* CliUi.context;
			assert.include(value.link?.({ file: "/repo/a.ts" }, "a.ts") ?? "", OPEN);
		}).pipe(Effect.provide(Layer.merge(withLinks, CliTheme.layerTest()))),
	);

	it.live("a nested provider without a link keeps its parent's", () =>
		Effect.gen(function* () {
			const bare = yield* CliUi.context.pipe(Effect.provide(CliTheme.layerTest({ color: "truecolor" })));
			assert.isUndefined(bare.link, "control: this value has none of its own");
			let seen: unknown;
			const Probe = (): ReactElement => {
				seen = inkModules().react.useContext(screenContext())?.link;
				return view();
			};
			const raw = yield* drawn(() => createElement(UiProvider, { value: bare }, createElement(Probe))).pipe(
				Effect.provide(withLinks),
			);
			assert.isFunction(seen);
			assert.include(raw, OPEN);
		}),
	);
});
