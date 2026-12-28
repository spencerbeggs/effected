import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import { BuiltDeclarations } from "@effected/testing/declarations";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(PACKAGE, "src");
/** The npm group of the build: the test pre-build refreshes it, and its declarations are the ones that ship. */
const BUILT = join(PACKAGE, "dist", "prod", "npm");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

/** The public names a source entrypoint re-exports: every name in its `export { … } from` lines, aliases resolved. */
const sourceExports = (text: string): ReadonlyArray<string> =>
	[...text.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}\s*from\s/gm)]
		.flatMap((match) => (match[1] ?? "").split(","))
		.map((name) =>
			(
				name
					.trim()
					.replace(/^type\s+/, "")
					.split(/\s+as\s+/)
					.at(-1) ?? ""
			).trim(),
		)
		.filter((name) => name !== "")
		.filter((name, index, names) => names.indexOf(name) === index)
		.sort();

const CONSUMER = `import { CliTheme, Doc, Render } from "@effected/cli-kit";
import type { KeyName, LiveOptions, Screen } from "@effected/cli-kit/ui";
import { CliUi, Confirm, DocView, UiProvider } from "@effected/cli-kit/ui";
import { CliUiTest } from "@effected/cli-kit/ui/testing";
import type { Scope } from "effect";
import { Console, Effect, Exit, Fiber, Option, Stream } from "effect";

const program = CliUi.run<number>(() => {
	throw new Error("never mounted");
}).pipe(Effect.provide(CliTheme.layerTest()));

export const provided: Effect.Effect<number, unknown, never> = program;
const screen: Screen<number> = () => {
	throw new Error("never mounted");
};
const keys: ReadonlyArray<KeyName> = ["up", "enter"];

// A screen draws on stdout: no stream option until interactivity can be read per stream.
// @ts-expect-error CliUiRunOptions has no stream
export const onStderr = CliUi.run(screen, { stream: "stderr" });
export const driven: Effect.Effect<number, unknown, never> = Effect.scoped(
	Effect.flatMap(CliUiTest.render(screen), (handle) =>
		Effect.andThen(handle.press({ char: "y" }, ...keys), handle.result),
	),
);
export const reason: "escape" | "interrupt" | undefined = Option.getOrUndefined(
	CliUiTest.cancelReason(Exit.fail("not cancelled")),
);

// okfit's verify step, verbatim: one toggle only when there are drafts, read back with a fallback.
declare const drafts: number;
export const verify = Effect.gen(function* () {
	const { confirmed, toggles } = yield* CliUi.run(
		Confirm.screen({
			message: "Publish the release?",
			toggles: drafts > 0 ? [{ key: "promote", label: \`promote \${drafts} drafts to stable\`, value: true }] : [],
		}),
	);
	const promote = toggles.promote ?? false;
	const mayBeAbsent: undefined extends typeof toggles.promote ? true : false = true;
	return { confirmed, promote, mayBeAbsent };
}).pipe(Effect.provide(CliTheme.layerTest()));
export const verified: Effect.Effect<{ confirmed: boolean; promote: boolean; mayBeAbsent: true }, unknown, never> =
	verify;

// A program that runs several screens, driven through a session: its layer satisfies CliUi.run's CliTheme.
export const sessioned: Effect.Effect<readonly [number, string, number], unknown, Scope.Scope> = Effect.gen(function* () {
	const session = yield* CliUiTest.session({ columns: 40, color: "none" });
	const program: Effect.Effect<number, unknown, never> = CliUi.run(screen).pipe(Effect.provide(session.layer));
	const fiber = yield* Effect.forkScoped(program);
	const first = yield* session.next({ contains: "Profile" });
	yield* first.chunk("down", "up");
	yield* first.press("enter");
	const frame: string = yield* first.plainFrame;
	return [yield* Fiber.join(fiber), frame, yield* session.mounts] as const;
});

// A display-only element under view: frames and rerender, and no result to wait for.
declare const element: Parameters<typeof CliUiTest.view>[0];
export const viewed: Effect.Effect<string, never, Scope.Scope> = Effect.gen(function* () {
	const view = yield* CliUiTest.view(element, { columns: 40 });
	yield* view.rerender(element);
	// @ts-expect-error a view has no result
	void view.result;
	return yield* view.plainFrame;
});

// A document drawn with the kit's own renderer, from the root's Doc IR: its props take the root's types.
export const docProps: Parameters<typeof DocView>[0] = {
	doc: [Doc.heading(2, "Results"), Doc.paragraph("a body")],
	ctx: Render.contextOf({ audience: "human", width: 40 }),
};

// A live view whose frame is a DocView, and a tree the kit did not mount under UiProvider with CliUi.context's value.
export const documented: Effect.Effect<void, never, Scope.Scope> = Effect.gen(function* () {
	const view = yield* CliUi.live({
		events: Stream.make<Array<number>>(1, 2, 3),
		initial: 0,
		reduce: (total: number, n: number) => total + n,
		render: (total: number) => DocView({ doc: [Doc.paragraph(\`total \${total}\`)] }),
		isStart: (n: number) => n === 1,
		isTerminal: (n: number) => n === 3,
	});
	yield* view.done;
}).pipe(Effect.provide(CliTheme.layerTest()));
export const hosted = Effect.map(CliUi.context, (value) =>
	UiProvider({ value: { ...value, size: { columns: 40, rows: 10 } }, children: DocView({ doc: Doc.paragraph("x") }) }),
).pipe(Effect.provide(CliTheme.layerTest()));

// A live view over a stream (vitest-agent's reporter), and the same view driven by the harness.
type Ev = { readonly _tag: "Start" } | { readonly _tag: "Tick" } | { readonly _tag: "End" };
declare const draw: LiveOptions<Ev, number>["render"];
const liveOptions = {
	initial: 0,
	reduce: (count: number, _event: Ev) => count + 1,
	render: draw,
	isStart: (event: Ev) => event._tag === "Start",
	isTerminal: (event: Ev) => event._tag === "End",
};
export const watched: Effect.Effect<number, never, Scope.Scope> = Effect.gen(function* () {
	const view = yield* CliUi.live({ ...liveOptions, events: Stream.make<Array<Ev>>({ _tag: "Start" }, { _tag: "End" }) });
	yield* Effect.provideService(Effect.log("above the frame"), Console.Console, view.logConsole);
	yield* view.done;
	return yield* view.state;
}).pipe(Effect.provide(CliTheme.layerTest()));
export const harnessed: Effect.Effect<string, never, Scope.Scope> = Effect.gen(function* () {
	const view = yield* CliUiTest.live({ ...liveOptions, columns: 40, color: "none" });
	yield* view.publish({ _tag: "Start" });
	yield* view.advance("80 millis");
	const frame: string = yield* view.plainFrame;
	yield* view.end;
	return frame + (yield* view.transcript);
});
`;

/** The live control: a requirement left unprovided must be reported, or the gate cannot fail. */
const UNPROVIDED = `import { CliUi } from "@effected/cli-kit/ui";
import type { Effect } from "effect";

export const unprovided: Effect.Effect<number, unknown, never> = CliUi.run<number>(() => {
	throw new Error("never mounted");
});
`;

const TSCONFIG = {
	compilerOptions: {
		strict: true,
		exactOptionalPropertyTypes: true,
		module: "nodenext",
		moduleResolution: "nodenext",
		target: "es2022",
		noEmit: true,
		skipLibCheck: true,
		types: ["node"],
	},
	files: ["consumer.ts", "unprovided.ts"],
};

/** Compile the two consumers against the built declarations, in a scratch directory outside the repo. */
const compileConsumers = (): ReadonlyArray<string> => {
	const fixture = mkdtempSync(join(tmpdir(), "cli-declarations-"));
	try {
		mkdirSync(join(fixture, "node_modules", "@effected"), { recursive: true });
		mkdirSync(join(fixture, "node_modules", "@types"), { recursive: true });
		symlinkSync(join(BUILT, "pkg"), join(fixture, "node_modules", "@effected", "cli-kit"), "dir");
		symlinkSync(realpathSync(join(PACKAGE, "node_modules", "effect")), join(fixture, "node_modules", "effect"), "dir");
		symlinkSync(
			realpathSync(join(PACKAGE, "node_modules", "@types", "node")),
			join(fixture, "node_modules", "@types", "node"),
			"dir",
		);
		writeFileSync(join(fixture, "consumer.ts"), CONSUMER);
		writeFileSync(join(fixture, "unprovided.ts"), UNPROVIDED);
		writeFileSync(join(fixture, "tsconfig.json"), JSON.stringify(TSCONFIG));
		// Run inside the fixture so tsc reports each file by its bare name.
		const result = spawnSync(TSC, ["-p", "."], { cwd: fixture, encoding: "utf8" });
		return `${result.stdout}${result.stderr}`
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "");
	} finally {
		rmSync(fixture, { recursive: true, force: true });
	}
};

/** Each source entrypoint with a surface of its own beside the root's, and the declarations built from it. */
const ENTRIES: ReadonlyArray<{ readonly source: string; readonly built: string }> = [
	{ source: "ui.ts", built: "ui.d.ts" },
	{ source: "ui-testing.ts", built: "ui-testing.d.ts" },
];

const files = BuiltDeclarations.files(join(BUILT, "pkg"));
const built = BuiltDeclarations.of(files);

/** The built package with `text` added to one of its declaration files. */
const withText = (file: string, text: string): BuiltDeclarations =>
	BuiltDeclarations.of({ ...files, [file]: `${files[file]}\n${text}` });

describe("the built declarations", () => {
	it("match the source entrypoints they were built from, or the gates below would read a stale build", () => {
		for (const entry of ENTRIES) {
			const source = sourceExports(readFileSync(join(SRC, entry.source), "utf8"));
			assert.isNotEmpty(source, `${entry.source} was read`);
			assert.deepStrictEqual(
				built.exportsOf(entry.built),
				source,
				`${entry.built} does not export what ${entry.source} does: run pnpm build --filter @effected/cli-kit`,
			);
		}
	});

	it("declare each type the entries share once, so no entry carries a copy of another's", () => {
		// CliUi.run's requirement, a type ./ui takes, and the types ./ui/testing takes from ./ui.
		for (const [entry, name, file] of [
			["index.d.ts", "CliTheme", "CliTheme.d.ts"],
			["index.d.ts", "StreamTheme", "CliTheme.d.ts"],
			["ui.d.ts", "CliUi", "ui/CliUi.d.ts"],
			["ui.d.ts", "Screen", "ui/CliUi.d.ts"],
		] as const) {
			assert.deepStrictEqual(built.declarationOf(entry, name), [file], name);
			assert.deepStrictEqual(built.filesDeclaring(name), [file], name);
		}
	});

	it("mutation control: an export missing from, or extra in, the built declarations is a mismatch", () => {
		const source = 'export { A, type B } from "./a.js";\nexport type { C as D } from "./c.js";\n';
		assert.deepStrictEqual(sourceExports(source), ["A", "B", "D"]);
		const dts = "export declare class A {}\ninterface B {}\ntype D = string;\nexport type { B, D };\n";
		const exportsOf = (text: string) => BuiltDeclarations.of({ "index.d.ts": text }).exportsOf("index.d.ts");
		assert.deepStrictEqual(exportsOf(dts), sourceExports(source));
		assert.notDeepEqual(exportsOf(dts.replace("export type { B, D };", "export type { B };")), sourceExports(source));
		assert.notDeepEqual(exportsOf(`${dts}export declare class E {}\n`), sourceExports(source));
		assert.deepStrictEqual(
			exportsOf("export type D = string;\nexport declare const D: unknown;\n"),
			["D"],
			"a name exported as both a type and a value counts once",
		);
		// The same against the real build.
		for (const { built: entry } of ENTRIES) {
			assert.include(withText(entry, "export declare class Extra {}").exportsOf(entry), "Extra", entry);
		}
	});

	it("mutation control: a copy of the root's CliTheme in a ui module is a second declaration", () => {
		const copied = withText("ui/CliUi.d.ts", "declare class CliTheme {}");
		assert.deepStrictEqual(copied.filesDeclaring("CliTheme"), ["CliTheme.d.ts", "ui/CliUi.d.ts"]);
	});

	it("let a consumer provide CliUi.run's CliTheme from the root entrypoint, leaving no requirement", () => {
		const diagnostics = compileConsumers();
		const consumer = diagnostics.filter((line) => line.startsWith("consumer.ts"));
		const unprovided = diagnostics.filter((line) => line.startsWith("unprovided.ts"));
		assert.deepStrictEqual(consumer, [], "the root's CliTheme satisfies ./ui, and okfit's Confirm snippet types");
		assert.isNotEmpty(unprovided, "live control: an unprovided CliTheme is reported, so the gate can fail");
		assert.isTrue(
			unprovided.some((line) => line.includes("CliTheme")),
			`the control fails for the requirement, not something else: ${unprovided.join(" | ")}`,
		);
	}, 60_000);

	it("name nothing in ui.d.ts or ui-testing.d.ts that a consumer cannot import", () => {
		for (const { built: entry } of ENTRIES) assert.deepStrictEqual(built.forgottenBy(entry), [], entry);
	});

	it("give every export of ui.d.ts and ui-testing.d.ts a release tag", () => {
		for (const { built: entry } of ENTRIES) assert.deepStrictEqual(built.untaggedBy(entry), [], entry);
	});

	it("mutation control: an unexported ui type a signature names is flagged, an exported or _base one is not", () => {
		const leak = "interface Forgotten {}\nexport interface CliUi { readonly forgotten: Forgotten }";
		assert.deepStrictEqual(withText("ui/CliUi.d.ts", leak).forgottenBy("ui.d.ts"), ["Forgotten (ui/CliUi.d.ts)"]);
		const exported = `${leak}\nexport { type Forgotten as CliUiForgotten };`;
		const listed = BuiltDeclarations.of({
			...files,
			"ui/CliUi.d.ts": `${files["ui/CliUi.d.ts"]}\n${exported}`,
			"ui.d.ts": `${files["ui.d.ts"]}\nexport { type CliUiForgotten } from "./ui/CliUi.js";`,
		});
		assert.deepStrictEqual(listed.forgottenBy("ui.d.ts"), [], "exporting it, renamed, answers the report");
		const base =
			"declare const Forgotten_base: unknown;\nexport interface CliUi { readonly base: typeof Forgotten_base }";
		assert.deepStrictEqual(withText("ui/CliUi.d.ts", base).forgottenBy("ui.d.ts"), []);
	});

	it("mutation control: an untagged export, or an untagged second declaration of a name, is flagged", () => {
		const untagged = "/** E, documented but untagged. */\nexport declare function E(): void;";
		assert.deepStrictEqual(withText("ui.d.ts", untagged).untaggedBy("ui.d.ts"), ["E"]);
		const tagged = "/**\n * E.\n * @public\n */\nexport declare function E(): void;";
		assert.deepStrictEqual(withText("ui.d.ts", tagged).untaggedBy("ui.d.ts"), []);
		const second = withText("ui/CliUi.d.ts", "export interface CliUi { readonly more: string }");
		assert.deepStrictEqual(second.untaggedBy("ui.d.ts"), ["CliUi"], "every declaration of a name needs its own tag");
	});
});

/**
 * The reviewed public surface of each subpath, pinned by name. The content guard above checks that a build matches
 * its source; this pins what the source may export at all, so adding or dropping an export is a deliberate edit here.
 */
const UI_TYPES_AND_VALUES = [
	"Binding",
	"CliUi",
	"CliUiFallbackOptions",
	"CliUiPromptOptions",
	"CliUiRunOptions",
	"Confirm",
	"ConfirmAction",
	"ConfirmInitOptions",
	"ConfirmResult",
	"ConfirmScreenOptions",
	"ConfirmState",
	"ConfirmToggle",
	"ConfirmViewProps",
	"DetachedLive",
	"DetachedLiveOptions",
	"DocView",
	"DocViewProps",
	"InkTextProps",
	"KeyHelp",
	"KeyHelpProps",
	"KeyHelpRow",
	"KeyName",
	"KeyTable",
	"LiveHandle",
	"LiveOptions",
	"MultiSelect",
	"MultiSelectAction",
	"MultiSelectAsideSize",
	"MultiSelectInitOptions",
	"MultiSelectItem",
	"MultiSelectScreenOptions",
	"MultiSelectSection",
	"MultiSelectState",
	"MultiSelectViewProps",
	"PinnedFit",
	"RouteStreamOptions",
	"RoutedStream",
	"Screen",
	"ScreenControl",
	"Select",
	"SelectAction",
	"SelectChoice",
	"SelectInitOptions",
	"SelectScreenOptions",
	"SelectState",
	"SelectViewProps",
	"Styled",
	"StyledProps",
	"Tab",
	"Tabs",
	"TabsAction",
	"TabsProps",
	"TerminalSize",
	"TextInput",
	"TextInputInitOptions",
	"TextInputScreenOptions",
	"TextInputState",
	"TextInputViewProps",
	"Toggle",
	"ToggleViewProps",
	"UiContextValue",
	"UiKey",
	"UiProvider",
	"UiProviderProps",
	"UiStreams",
	"UiStreamsShape",
	"UseKeysOptions",
	"Viewport",
	"ViewportMove",
	"ViewportRow",
	"ViewportState",
	"ViewportViewProps",
	"inkProps",
	"useGlyphs",
	"useKeys",
	"useStyle",
	"useTerminalSize",
	"useTheme",
];
const UI_VALUES = [
	"CliUi",
	"Confirm",
	"DocView",
	"KeyHelp",
	"KeyTable",
	"MultiSelect",
	"Select",
	"Styled",
	"Tabs",
	"TextInput",
	"Toggle",
	"UiKey",
	"UiProvider",
	"UiStreams",
	"Viewport",
	"inkProps",
	"useGlyphs",
	"useKeys",
	"useStyle",
	"useTerminalSize",
	"useTheme",
];
const UI_TESTING_TYPES_AND_VALUES = [
	"CliUiTest",
	"CliUiTestHandle",
	"CliUiTestLive",
	"CliUiTestNextOptions",
	"CliUiTestOptions",
	"CliUiTestScreen",
	"CliUiTestSession",
	"CliUiTestSessionOptions",
	"CliUiTestView",
];

describe("the published manifest", () => {
	it("declares every type package ui.d.ts imports as an optional peer, beside the runtime peers it types", () => {
		const { packages } = ModuleGraph.walk(join(BUILT, "pkg", "ui.d.ts"), { extension: ".d.ts" });
		assert.include(packages, "react", "the control: what ui.d.ts reaches names React's types");
		const manifest = JSON.parse(readFileSync(join(BUILT, "pkg", "package.json"), "utf8")) as {
			readonly peerDependencies?: Record<string, string>;
			readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
		};
		// React ships no types, so without @types/react a consumer under skipLibCheck silently gets any for every view.
		assert.strictEqual(manifest.peerDependencies?.["@types/react"], manifest.peerDependencies?.react);
		assert.isTrue(manifest.peerDependenciesMeta?.["@types/react"]?.optional === true, "optional, as react is");
	});
});

describe("the reviewed ./ui and ./ui/testing surfaces", () => {
	it("each built .d.ts exports exactly the reviewed names", () => {
		assert.deepStrictEqual(built.exportsOf("ui.d.ts"), UI_TYPES_AND_VALUES);
		assert.deepStrictEqual(built.exportsOf("ui-testing.d.ts"), UI_TESTING_TYPES_AND_VALUES);
	});

	it("each built module exports exactly the reviewed values", async () => {
		const ui = (await import(join(BUILT, "pkg", "ui.js"))) as Record<string, unknown>;
		const testing = (await import(join(BUILT, "pkg", "ui-testing.js"))) as Record<string, unknown>;
		assert.deepStrictEqual(Object.keys(ui).sort(), UI_VALUES);
		assert.deepStrictEqual(Object.keys(testing).sort(), ["CliUiTest"]);
	});

	it("the members the reviewed lists add are on the built declarations", () => {
		for (const [entry, name, members] of [
			["ui.d.ts", "Tabs", ["columnKeys"]],
			["ui.d.ts", "KeyTable", ["root"]],
			["ui.d.ts", "CliUi", ["prompt", "fallback"]],
			["ui.d.ts", "LiveHandle", ["printAbove"]],
			["ui.d.ts", "DetachedLive", ["printAbove"]],
			["ui-testing.d.ts", "CliUiTest", ["session", "view", "cancelReason"]],
			["ui-testing.d.ts", "CliUiTestScreen", ["chunk"]],
			["ui-testing.d.ts", "CliUiTestSession", ["next", "mounts"]],
			["ui-testing.d.ts", "CliUiTestLive", ["write"]],
		] as const) {
			assert.includeMembers([...built.membersOf(entry, name)], [...members], `${name} of ${entry}`);
		}
	});
});
