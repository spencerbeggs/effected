import { assert, describe, it } from "@effect/vitest";
import type { OutputBundle, OutputChunk, OutputOptions } from "rolldown";
import { rolldown } from "rolldown";
import { parseAst } from "rolldown/parseAst";
import { pureCallsPlugin, pureMarks } from "../../src/passes/pure-calls-plugin.js";

const PACKAGE_DIR = "/ws/pkg";
/** As rolldown prints its own. */
const MARK = "/* @__PURE__ */ ";

interface BuildOptions {
	readonly entry?: string;
	readonly exclude?: ReadonlyArray<string>;
	readonly onExcluded?: (path: string) => void;
	readonly output?: OutputOptions;
}

/** Each chunk rolldown and the plugin make of `files`, whose ids are absolute paths, by file name. */
const build = async (
	files: Readonly<Record<string, string>>,
	{ entry = `${PACKAGE_DIR}/src/main.ts`, exclude = [], onExcluded, output = {} }: BuildOptions = {},
): Promise<Readonly<Record<string, string>>> => {
	const bundle = await rolldown({
		input: entry,
		external: (id) => !id.startsWith("/") && !id.startsWith("."),
		plugins: [
			{
				name: "files",
				resolveId: (id, importer) => {
					const path = new URL(id, `file://${importer ?? "/"}`).pathname;
					return path in files ? path : null;
				},
				load: (id) => files[id] ?? null,
			},
			pureCallsPlugin({ packageDir: PACKAGE_DIR, exclude, ...(onExcluded !== undefined ? { onExcluded } : {}) }),
		],
	});
	const { output: written } = await bundle.generate(output);
	return Object.fromEntries(written.flatMap((file) => (file.type === "chunk" ? [[file.fileName, file.code]] : [])));
};

/** What the build makes of one source module. */
const marked = async (source: string, options: BuildOptions = {}): Promise<string> =>
	(await build({ [`${PACKAGE_DIR}/src/main.ts`]: source }, options))["main.js"] ?? "";

/** What the plugin makes of a chunk whose final code is `code`, exactly as given, whatever rolldown would print. */
const markedChunk = async (
	code: string,
	chunk: Partial<OutputChunk> = {},
	format = "es",
	packageDir = PACKAGE_DIR,
): Promise<string> => {
	const fileName = chunk.fileName ?? "main.js";
	const whole = {
		type: "chunk",
		fileName,
		code,
		map: null,
		sourcemapFileName: null,
		moduleIds: [`${PACKAGE_DIR}/src/main.ts`],
		...chunk,
	} as unknown as OutputChunk;
	const hook = pureCallsPlugin({ packageDir, exclude: [] }).generateBundle as (
		options: unknown,
		bundle: OutputBundle,
	) => Promise<void>;
	await hook({ format }, { [fileName]: whole });
	return whole.code;
};

/** `want` with each `@` written as the mark, against the source with every `@` taken out. */
const assertMarks = async (want: string): Promise<void> => {
	assert.strictEqual(await markedChunk(want.replaceAll("@", "")), want.replaceAll("@", MARK));
};

describe("the calls a module binds while it loads", () => {
	it("a layer", async () => {
		assert.include(
			await marked('import { Layer } from "effect";\nexport const layer = Layer.effect("Tag", 1);'),
			`const layer = ${MARK}Layer.effect("Tag", 1);`,
		);
	});

	it("a service class, once for its two calls", async () => {
		assert.include(
			await marked(
				'import { Context } from "effect";\nexport class Store extends Context.Service<Store, string>()("Store") {}',
			),
			`extends ${MARK}Context.Service()("Store") {`,
		);
	});

	it("a schema class and the calls among its fields", async () => {
		assert.include(
			await marked(
				'import { Schema } from "effect";\nexport class A extends Schema.Class<A>("A")({ n: Schema.optional(Schema.String) }) {}',
			),
			`extends ${MARK}Schema.Class("A")({ n: ${MARK}Schema.optional(Schema.String) }) {`,
		);
	});

	it("a tagged error", async () => {
		assert.include(
			await marked('import { Data } from "effect";\nexport class E extends Data.TaggedError("E")<{}> {}'),
			`extends ${MARK}Data.TaggedError("E") {`,
		);
	});

	it("a dual function", async () => {
		assert.include(
			await marked(
				'import { dual } from "effect/Function";\nexport const add = dual(2, (a: number, b: number) => plus(a, b));',
			),
			`const add = ${MARK}dual(2, (a, b) => plus(a, b));`,
		);
	});

	it("a named effect, and nothing in its body", async () => {
		const code = await marked(
			'import { Effect } from "effect";\nexport const go = Effect.fn("x")(function* () { const one = yield* step(); return one; });',
		);
		assert.include(code, `const go = ${MARK}Effect.fn("x")(function* () {`);
		assert.include(code, "yield* step()");
		assert.strictEqual(code.split("__PURE__").length, 2);
	});

	it("a static field, and no instance field, method or block", async () => {
		await assertMarks(
			"class A { static a = @f(); static #b = @g(); c = h(); static d() { const x = i(); } static { const y = j(); k(); } }",
		);
	});

	it("a new, with and without arguments", async () => {
		await assertMarks("const a = @new Map(); const b = @new Map; const c = @new (@pick())(1);");
	});

	it("a default export", async () => {
		await assertMarks("export default @make();");
		assert.include(await marked("export default make();"), `${MARK}make()`);
	});

	it("a call inside an expression", async () => {
		await assertMarks(
			"const a = { [@k()]: @f(), get g() { return h(); } }, b = [@f(), ...@g()], c = x ? @f() : y ?? @g(), d = @f().e, z = (@f());",
		);
		await assertMarks("const a = @a.b(@c()).d(@e()), b = @a?.b();");
		await assertMarks(`const a = \`\${@f()}\`, b = f\`x\${@g()}\`;`);
	});

	it("a call whose callee only makes or reads a value", async () => {
		await assertMarks('const a = @(0, e.dual)(2); const b = @a().b(); const c = @Context.Service()("id");');
		await assertMarks(
			"const a = @new Foo().bar(); const b = @a?.().b?.(); const c = @f`x`.g(); const d = @import.meta.resolve('x');",
		);
		await assertMarks("class A extends B { static a = @super.make(); static b = @this.make().c(); }");
		await assertMarks("const a = @make(async () => { await init(); x = 1; }).b(await init());");
	});

	it("an immediately invoked function, whose body is its own", async () => {
		await assertMarks("const a = @(() => { const b = register(); return b; })(); const c = (@function () { d(); }());");
	});
});

describe("the calls it leaves alone", () => {
	it("a bare call, whose arguments and discarded values are bare too", async () => {
		await assertMarks(
			"register(); register(make()); new Thing(); a = make(); if (on()) off(); for (const x of xs()) y(x);",
		);
		await assertMarks("const a = (register(), @make()), b = void register();");
	});

	it("a call in a function, a default parameter or a method", async () => {
		await assertMarks(
			"function a(x = f()) { return g(); } const b = (x = f()) => g(); const c = { d() { return f(); } }; class E { f(x = g()) { return h(); } }",
		);
	});

	it("an awaited call, whose waiting is an effect", async () => {
		await assertMarks("const a = await init(); const b = @wrap(await init(make()));");
	});

	it("a call whose callee does something of its own, which a mark would drop with it", async () => {
		// Nothing in these is marked, though several hold a call that starts where the outer one does.
		for (const callee of [
			"(await init()).db",
			'(await import("./x")).make',
			'import("./x").then',
			"make(await init()).db",
			"make(await init())",
			"make(x++).db",
			"(x = register()).foo",
			"o[x++]",
			"(delete o.x, make)",
			"make(void register()).db",
			"make(class { static { register(); } }).db",
			"new (await init())",
		]) {
			await assertMarks(`const a = ${callee}();`);
		}
		await assertMarks("class A extends (await init()).Base() {}");
		await assertMarks("const a = (register(), make)();");
		await assertMarks("const a = (new Thing(), make)();");
		for (const code of [
			'const a = require("x").make();',
			'const a = require("x")("y");',
			'const a = make(require("x")).y();',
		]) {
			assert.strictEqual(await markedChunk(code, { fileName: "main.cjs" }, "cjs"), code);
		}
		// The arguments are kept whatever the mark says, so they are read on their own.
		await assertMarks("const a = (await init()).db(@make());");
		await assertMarks("const a = (@make(await init())).db();");
	});

	it("an assignment's value, which another binding holds", async () => {
		await assertMarks("const a = (x = register()); const b = (o.x = register());");
	});

	it("a require, which is an import", async () => {
		assert.strictEqual(
			await markedChunk('const a = require("a"); const b = make();', { fileName: "main.cjs" }, "cjs"),
			`const a = require("a"); const b = ${MARK}make();`,
		);
	});

	it("sloppy code, in a CommonJS chunk it still reads", async () => {
		assert.strictEqual(
			await markedChunk("x = 010; const a = make(); return;", { fileName: "main.cjs" }, "cjs"),
			`x = 010; const a = ${MARK}make(); return;`,
		);
	});

	it("a call that is already marked", async () => {
		for (const mark of ["/* @__PURE__ */ ", "/*#__PURE__*/", "/* #__PURE__ */\n\t"]) {
			const code = `const a = ${mark}make(); const b = ${mark}(make()); class C extends ${mark}make()() {}`;
			assert.strictEqual(await markedChunk(code), code);
		}
		const once = await markedChunk("const a = make(f());");
		assert.strictEqual(await markedChunk(once), once);
	});

	it("the text of a call in a string, a template, a regular expression or a comment", async () => {
		await assertMarks('const a = "b = c()", d = `e = f()`, g = /h = i()/; // const j = k()\n/* const l = m() */');
	});
});

describe("where a mark goes", () => {
	it("never makes a line comment of a division", async () => {
		assert.strictEqual(await markedChunk("const a=b/c();"), `const a=b/ ${MARK}c();`);
		assert.strictEqual(await markedChunk("const a=b*c();"), `const a=b*${MARK}c();`);
	});

	it("counts offsets past text outside the BMP", async () => {
		await assertMarks('const a = "é😀"; const b = @c();');
	});

	it("names each callee, in order", () => {
		const code = "class A extends B.C()(d()) {}\nconst e = new F();";
		assert.deepStrictEqual(pureMarks(code, parseAst(code)), [
			{ at: code.indexOf("B.C"), callee: "B.C()" },
			{ at: code.indexOf("d()"), callee: "d" },
			{ at: code.indexOf("new F"), callee: "F" },
		]);
	});

	it("holds in minified output", async () => {
		const code = await marked(
			"export const one = make(1);\nexport class Two extends make(2) { static three = make(3); }\nregister();",
			{ output: { minify: true } },
		);
		assert.strictEqual(code.split(`${MARK}make(`).length, 4, code);
		assert.notInclude(code, `${MARK}register`);
		parseAst(code);
	});
});

describe("the chunks it reads", () => {
	const MAIN = `${PACKAGE_DIR}/src/main.ts`;
	const SIDE = `${PACKAGE_DIR}/src/side.ts`;

	it("an excluded module is untouched", async () => {
		const files = {
			[MAIN]: 'export { side } from "./side.ts";\nexport const main = make();',
			[SIDE]: "export const side = register();",
		};
		for (const exclude of [["src/side.ts"], ["./src/side.ts"], [SIDE]]) {
			const seen: Array<string> = [];
			const code = await build(files, {
				exclude,
				onExcluded: (path) => seen.push(path),
				output: { preserveModules: true },
			});
			assert.include(code["side.js"], "const side = register();");
			assert.include(code["main.js"], `${MARK}make()`);
			assert.deepStrictEqual(seen, exclude);
		}
		// Bundled into one chunk, the module takes the others with it.
		const code = await build(files, { exclude: ["src/side.ts"] });
		assert.include(code["main.js"], "make()");
		assert.notInclude(code["main.js"], "PURE");
	});

	it("an exclude that names no module of the build is not reported as one", async () => {
		const seen: Array<string> = [];
		const code = await marked("export const main = make();", {
			exclude: ["src/gone.ts", "src", "main.ts", "src\\main.ts"],
			onExcluded: (path) => seen.push(path),
		});
		assert.include(code, `${MARK}make()`);
		assert.deepStrictEqual(seen, []);
	});

	it("a chunk holding a dependency is untouched", async () => {
		for (const dependency of [
			`${PACKAGE_DIR}/node_modules/dep/index.js`,
			"/ws/node_modules/.pnpm/dep@1.0.0/node_modules/dep/index.js",
			"/ws/pkg-sibling/src/index.ts",
		]) {
			const files = {
				[MAIN]: `import { dep } from "${dependency}";\nexport const main = make(dep);`,
				[dependency]: "export const dep = other();",
			};
			assert.notInclude((await build(files))["main.js"], "PURE", dependency);
			const split = Object.values(await build(files, { output: { preserveModules: true } }));
			assert.strictEqual(split.length, 2);
			assert.isTrue(split.some((code) => code.includes(`${MARK}make(dep)`)));
			assert.isTrue(split.some((code) => code.includes("= other()")));
		}
	});

	it("a chunk holding rolldown's own runtime is marked", async () => {
		const code = await build(
			{ [MAIN]: 'export * as Side from "./side.ts";', [SIDE]: "export const side = make();" },
			{ output: { format: "cjs" } },
		);
		// The control: the helper is what puts the runtime in the chunk.
		assert.include(code["main.js"], "var __exportAll");
		assert.include(code["main.js"], `const side = ${MARK}make();`);
	});

	it("a chunk holding a plugin's virtual module is untouched", async () => {
		const code = "const a = make();";
		// The package a build runs in, against which a relative id would resolve.
		const cwd = process.cwd();
		assert.notStrictEqual(await markedChunk(code, { moduleIds: [`${cwd}/src/main.ts`] }, "es", cwd), code);
		for (const id of ["\0virtual:thing", "virtual:thing"]) {
			assert.strictEqual(await markedChunk(code, { moduleIds: [`${cwd}/src/main.ts`, id] }, "es", cwd), code);
		}
		// Rolldown's helpers alone, as an unbundled `.cjs` build writes them, are no module of the package.
		assert.strictEqual(await markedChunk(code, { moduleIds: ["\0rolldown/runtime.js"] }), code);
	});

	it("a chunk with a source map is untouched", async () => {
		for (const sourcemap of [true, "inline", "hidden"] as const) {
			const code = await marked("export const main = make();", { output: { sourcemap } });
			assert.include(code, "const main = make();", String(sourcemap));
		}
	});

	it("a declaration file and a chunk the parser refuses are untouched", async () => {
		const declaration = "declare const a: string;\ndeclare class B extends C() {}";
		assert.strictEqual(await markedChunk(declaration, { fileName: "main.d.ts" }), declaration);
		const jsx = "const a = <b c={d()} />;";
		assert.strictEqual(await markedChunk(jsx), jsx);
	});
});
