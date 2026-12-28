/**
 * Reading a package's built declaration files through the TypeScript checker, for a test over `dist/prod/npm/pkg`.
 *
 * @remarks
 * An entry of its own: it loads the compiler's API, which the tests that import `@effected/testing` do not need and the
 * package that inlines that entry must not carry.
 *
 * @packageDocumentation
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Node, Statement, StringLiteral } from "typescript/ast";
import {
	SyntaxKind,
	isClassDeclaration,
	isEnumDeclaration,
	isExportDeclaration,
	isFunctionDeclaration,
	isIdentifier,
	isImportDeclaration,
	isImportTypeNode,
	isInterfaceDeclaration,
	isLiteralTypeNode,
	isModuleDeclaration,
	isSourceFile,
	isStringLiteral,
	isTypeAliasDeclaration,
	isVariableStatement,
} from "typescript/ast";
import { createFileSystemLayer, createFileSystemWithLib } from "typescript/fs";
import type { Checker, Program, Symbol as TypeScriptSymbol } from "typescript/sync";
import { API, ModuleKind, ModuleResolutionKind, ScriptTarget, SymbolFlags } from "typescript/sync";

/**
 * A package's declaration files and its `package.json`, as text keyed by the path under the package directory. A
 * mutation control is a copy with one file changed.
 */
export type DeclarationFiles = Readonly<Record<string, string>>;

/** One top-level declaration: the file it is in and the statement that makes it. */
interface TopLevel {
	readonly file: string;
	readonly name: string;
	readonly statement: Statement;
}

const DECLARATION_FILE = /\.d\.[cm]?ts$/;
const RELEASE_TAGS = ["public", "beta", "alpha", "internal"];
/** Where the files stand in the in-memory filesystem a {@link BuiltDeclarations} reads. */
const ROOT = "/pkg/";
const OPTIONS = {
	module: ModuleKind.NodeNext,
	moduleResolution: ModuleResolutionKind.NodeNext,
	target: ScriptTarget.ESNext,
	strict: true,
	exactOptionalPropertyTypes: true,
	noEmit: true,
	types: [],
};

/** One compiler client per process, started on first use. It does not hold the process open. */
let client: API | undefined;
const api = (): API => {
	client ??= new API();
	return client;
};

/** The names a top-level statement declares: none for an import, an export list or anything else. */
const namesOf = (statement: Statement): ReadonlyArray<string> => {
	if (isVariableStatement(statement)) {
		return statement.declarationList.declarations.flatMap(({ name }) => (isIdentifier(name) ? [name.text] : []));
	}
	if (
		isClassDeclaration(statement) ||
		isInterfaceDeclaration(statement) ||
		isTypeAliasDeclaration(statement) ||
		isFunctionDeclaration(statement) ||
		isEnumDeclaration(statement) ||
		isModuleDeclaration(statement)
	) {
		return statement.name !== undefined && isIdentifier(statement.name) ? [statement.name.text] : [];
	}
	return [];
};

/** The statement `declaration` is, or is a variable of, when that statement stands at the top level of its file. */
const topLevelStatement = (declaration: Node): Statement | undefined => {
	const statement: Node | undefined =
		declaration.kind === SyntaxKind.VariableDeclaration ? declaration.parent?.parent : declaration;
	return statement?.parent !== undefined && isSourceFile(statement.parent) ? (statement as Statement) : undefined;
};

/** What `pick` answers for each node under `node`, itself included. */
const pickIn = <A>(node: Node, pick: (each: Node) => A | undefined): ReadonlyArray<A> => {
	const found: Array<A> = [];
	const visit = (each: Node): undefined => {
		const picked = pick(each);
		if (picked !== undefined) found.push(picked);
		each.forEachChild(visit);
		return undefined;
	};
	visit(node);
	return found;
};

/** Every identifier under `node`, itself included. */
const identifiersIn = (node: Node): ReadonlyArray<Node> =>
	pickIn(node, (each) => (isIdentifier(each) ? each : undefined));

/** The module specifier `node` takes names from. An import for its side effects alone, such as a stylesheet's, takes none. */
const specifierOf = (node: Node): StringLiteral | undefined => {
	let specifier: Node | undefined;
	if (isImportDeclaration(node)) specifier = node.importClause === undefined ? undefined : node.moduleSpecifier;
	else if (isExportDeclaration(node)) specifier = node.moduleSpecifier;
	else if (isImportTypeNode(node)) specifier = isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
	return specifier !== undefined && isStringLiteral(specifier) ? specifier : undefined;
};

/** The doc comment that immediately precedes `statement`, empty when there is none. */
const docCommentOf = (statement: Statement): string => {
	const leading = statement.getSourceFile().text.slice(statement.pos, statement.getStart());
	return /\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*$/.exec(leading)?.[0] ?? "";
};

/** The declaration file an `exports` value publishes, under its `types` condition wherever that is nested. */
const typesOf = (value: unknown): ReadonlyArray<string> => {
	if (typeof value === "string") return DECLARATION_FILE.test(value) ? [value.replace(/^\.\//, "")] : [];
	if (typeof value !== "object" || value === null) return [];
	return Object.values(value).flatMap(typesOf);
};

/**
 * What a built package's declarations say, read through the TypeScript checker, so a test states the same property
 * whether an entry's `.d.ts` holds its declarations or re-exports them from the modules that do.
 *
 * @remarks
 * Only the given files are read: an import of another package leads nowhere, and no answer here depends on one. Use
 * {@link BuiltDeclarations.typeErrors} for what a consumer that has those packages sees.
 *
 * An `entry` is a file's path under the package directory, such as `testing.d.ts`.
 *
 * @example
 * ```ts
 * import { BuiltDeclarations } from "@effected/testing/declarations";
 *
 * const files = BuiltDeclarations.files(BUILT);
 * const built = BuiltDeclarations.of(files);
 * assert.deepStrictEqual(built.exportsOf("testing.d.ts"), ["Fixture"]);
 * assert.deepStrictEqual(built.forgottenBy("testing.d.ts"), []);
 * // the mutation control
 * const leaky = `${files["testing.d.ts"]}\ninterface Leaked {}\nexport declare const leak: Leaked;\n`;
 * assert.deepStrictEqual(
 * 	BuiltDeclarations.of({ ...files, "testing.d.ts": leaky }).forgottenBy("testing.d.ts"),
 * 	["Leaked (testing.d.ts)"],
 * );
 * ```
 */
export class BuiltDeclarations {
	private constructor(
		private readonly program: Program,
		private readonly checker: Checker,
		/** The files' own spelling by the compiler's, which may fold case. */
		private readonly spelling: ReadonlyMap<string, string>,
		private readonly topLevel: ReadonlyArray<TopLevel>,
		private readonly entries: ReadonlyArray<string>,
	) {}

	/** Reads the declaration files and `package.json` of the package at `directory`. */
	static readonly files = (directory: string): DeclarationFiles =>
		Object.fromEntries(
			readdirSync(directory, { recursive: true, encoding: "utf8" })
				.map((file) => file.split("\\").join("/"))
				.filter((file) => file === "package.json" || DECLARATION_FILE.test(file))
				.map((file) => [file, readFileSync(join(directory, file), "utf8")]),
		);

	/** The program over `files` alone. */
	static readonly of = (files: DeclarationFiles): BuiltDeclarations => {
		const names = Object.keys(files).filter((file) => DECLARATION_FILE.test(file));
		const { operation } = api().createSnapshot({
			fileSystem: createFileSystemWithLib(Object.entries(files).map(([file, text]) => [`${ROOT}${file}`, text])),
			createPrograms: [{ rootFiles: names.map((file) => `${ROOT}${file}`), compilerOptions: OPTIONS }],
		});
		const [program] = operation.createdPrograms;
		const topLevel = names.flatMap((file) =>
			(program.getSourceFile(`${ROOT}${file}`)?.statements ?? []).flatMap((statement) =>
				namesOf(statement).map((name) => ({ file, name, statement })),
			),
		);
		const { checker } = program.getProject();
		/** Whether `file` is one of the files and a module: an ambient `.d.ts` may be published too, and exports nothing. */
		const isModule = (file: string): boolean => {
			const source = file in files ? program.getSourceFile(`${ROOT}${file}`) : undefined;
			return source !== undefined && checker.getSymbolAtLocation(source) !== undefined;
		};
		const manifest = JSON.parse(files["package.json"] ?? "{}") as { readonly exports?: Record<string, unknown> };
		return new BuiltDeclarations(
			program,
			checker,
			new Map(names.map((file) => [program.getCanonicalFileName(`${ROOT}${file}`), file])),
			topLevel,
			[...new Set(Object.values(manifest.exports ?? {}).flatMap(typesOf))].filter(isModule),
		);
	};

	/** Every name `entry` exports, a name that is both a type and a value once, sorted. */
	exportsOf(entry: string): ReadonlyArray<string> {
		return this.exported(entry)
			.map(({ name }) => name)
			.sort();
	}

	/**
	 * The files that hold the declaration an entry's export leads to, sorted: the same answer from two entries means
	 * they export one declaration, and not a copy each.
	 */
	declarationOf(entry: string, name: string): ReadonlyArray<string> {
		const symbol = this.exportNamed(entry, name);
		return symbol === undefined ? [] : [...new Set(this.declarations(symbol).map(({ file }) => file))].sort();
	}

	/** The text of each declaration an entry's export leads to, its doc comment included. */
	textOf(entry: string, name: string): ReadonlyArray<string> {
		const symbol = this.exportNamed(entry, name);
		if (symbol === undefined) return [];
		return this.declarations(symbol).map(({ statement }) =>
			statement.getSourceFile().text.slice(statement.pos, statement.end).trim(),
		);
	}

	/** Every file that declares `name` at its top level, exported or not, sorted. */
	filesDeclaring(name: string): ReadonlyArray<string> {
		return [...new Set(this.topLevel.filter((each) => each.name === name).map(({ file }) => file))].sort();
	}

	/** The names of what an entry's class or interface `name` declares itself, statics included, sorted. */
	membersOf(entry: string, name: string): ReadonlyArray<string> {
		const symbol = this.exportNamed(entry, name);
		if (symbol === undefined) return [];
		return [...symbol.getMembers().values(), ...symbol.getExports().values()].map((member) => member.name).sort();
	}

	/**
	 * Each declaration a signature of `entry` names that no entry of the package exports, as `<name> (<file>)`, sorted.
	 *
	 * @remarks
	 * What API Extractor calls a forgotten export: a consumer can be handed such a type and has no way to name it. What a
	 * forgotten declaration names in turn counts too. The `X_base` constant a Schema or Context class extends is the one
	 * sanctioned kind, so it is followed and not reported.
	 *
	 * Throws when a file the entry reaches takes a name from a relative path that leads to no file of the package, since
	 * what it names there cannot be read. An import of another package is skipped.
	 */
	forgottenBy(entry: string): ReadonlyArray<string> {
		this.requireImports(entry);
		const published = new Set(
			[entry, ...this.entries].flatMap((each) =>
				this.exported(each).flatMap(({ symbol }) => this.declarations(symbol).map(({ statement }) => statement)),
			),
		);
		const forgotten = new Set<string>();
		const seen = new Set<Node>();
		const queue = this.exported(entry).flatMap(({ symbol }) => this.declarations(symbol));
		for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
			if (seen.has(next.statement)) continue;
			seen.add(next.statement);
			for (const symbol of this.checker.getSymbolAtLocation(identifiersIn(next.statement))) {
				if (symbol === undefined) continue;
				for (const named of this.declarations(this.resolve(symbol))) {
					if (published.has(named.statement)) continue;
					if (!named.name.endsWith("_base")) forgotten.add(`${named.name} (${named.file})`);
					queue.push(named);
				}
			}
		}
		return [...forgotten].sort();
	}

	/**
	 * Every name `entry` exports with a declaration that no doc comment carrying a release tag immediately precedes,
	 * sorted. Each declaration of a name needs its own, and a name re-exported from another package has none to read.
	 * With `tag`, only that one counts.
	 */
	untaggedBy(entry: string, tag?: "public" | "beta" | "alpha" | "internal"): ReadonlyArray<string> {
		const wanted = new RegExp(`@(?:${tag ?? RELEASE_TAGS.join("|")})\\b`);
		return this.exported(entry)
			.filter(({ symbol }) => {
				const declarations = this.declarations(symbol);
				return declarations.length === 0 || declarations.some(({ statement }) => !wanted.test(docCommentOf(statement)));
			})
			.map(({ name }) => name)
			.sort();
	}

	/**
	 * What TypeScript reports for a consumer's `source` compiled against the package at `directory`, one line each.
	 *
	 * @remarks
	 * The consumer is a file that exists only in the compiler's view, inside the package directory: an import of the
	 * package's own name goes through its published `exports`, and its dependencies are the ones installed above it.
	 */
	static readonly typeErrors = (directory: string, source: string): ReadonlyArray<string> => {
		const consumer = join(directory, "__consumer.ts");
		const { operation } = api().createSnapshot({
			fileSystem: createFileSystemLayer([[consumer, source]]),
			createPrograms: [{ rootFiles: [consumer], compilerOptions: { ...OPTIONS, skipLibCheck: true } }],
		});
		const [program] = operation.createdPrograms;
		return [...program.getSyntacticDiagnostics(consumer), ...program.getSemanticDiagnostics(consumer)].map(
			({ code, text }) => `TS${code}: ${text}`,
		);
	};

	/** What `entry` exports, each name with the symbol its re-exports lead to. */
	private exported(entry: string): ReadonlyArray<{ readonly name: string; readonly symbol: TypeScriptSymbol }> {
		const file = this.program.getSourceFile(`${ROOT}${entry}`);
		const module = file === undefined ? undefined : this.checker.getSymbolAtLocation(file);
		if (module === undefined) throw new Error(`BuiltDeclarations: ${entry} is not a module of the package`);
		return this.checker
			.getExportsOfModule(module)
			.map((symbol) => ({ name: symbol.name, symbol: this.resolve(symbol) }));
	}

	/** Throws when a relative import of `entry`, or of any file it leads to, leads nowhere. */
	private requireImports(entry: string): void {
		const files = new Set([entry]);
		// A Set visits what is added to it while it is walked, so this reaches every file.
		for (const file of files) {
			const source = this.program.getSourceFile(`${ROOT}${file}`);
			if (source === undefined) continue;
			for (const specifier of pickIn(source, specifierOf)) {
				const module = this.checker.getSymbolAtLocation(specifier);
				if (module === undefined && /^\.\.?(?:\/|$)/.test(specifier.text)) {
					throw new Error(
						`BuiltDeclarations: ${file} imports "${specifier.text}", which leads to no file of the package`,
					);
				}
				for (const { path } of module?.declarations ?? []) {
					const target = this.spelling.get(path);
					if (target !== undefined) files.add(target);
				}
			}
		}
	}

	private exportNamed(entry: string, name: string): TypeScriptSymbol | undefined {
		return this.exported(entry).find((each) => each.name === name)?.symbol;
	}

	private resolve(symbol: TypeScriptSymbol): TypeScriptSymbol {
		return (symbol.flags & SymbolFlags.Alias) === 0 ? symbol : this.checker.getAliasedSymbol(symbol);
	}

	/** The top-level declarations of `symbol` in the package's own files: none for a member, a parameter or a module. */
	private declarations(symbol: TypeScriptSymbol): ReadonlyArray<TopLevel> {
		return symbol.declarations.flatMap((handle) => {
			const file = this.spelling.get(handle.path);
			const declaration = file === undefined ? undefined : handle.resolve();
			const statement = declaration === undefined ? undefined : topLevelStatement(declaration);
			return file === undefined || statement === undefined ? [] : [{ file, name: symbol.name, statement }];
		});
	}
}
