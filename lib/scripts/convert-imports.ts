/**
 * The codemod that moves the importers of a converted package onto its modules (`pnpm convert:imports`).
 *
 * @remarks
 * `import { sealSpan } from "@effected/telemetry"` becomes `import * as SpanSeal from "@effected/telemetry/SpanSeal"`,
 * and every use of `sealSpan` becomes `SpanSeal.seal`, by a table of the package's old names. The rules, the table's
 * format and what is left to do by hand are step 6 of okf/runbooks/convert-a-package.md.
 *
 * Only identifiers and import statements are edited, never a string, a template or a regular expression. A checker
 * with no library and no module resolution binds each identifier to its import, so a local that shadows an old name
 * keeps it. A file with a shape the table cannot settle is refused whole, with the line of each reason.
 *
 * The installed TypeScript 7 has no JavaScript compiler API, so this loads the TypeScript 6.0.3 that another tool's
 * dependencies bring, by its path in the pnpm store.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as Schema from "effect/Schema";
import { workingFiles } from "../../__test__/support/tracked-files.js";
import type ts from "../../node_modules/.pnpm/typescript@6.0.3/node_modules/typescript/lib/typescript.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The TypeScript whose compiler API parses and binds each file. */
export const TYPESCRIPT_PATH = join(ROOT, "node_modules/.pnpm/typescript@6.0.3/node_modules/typescript");

const USAGE = "usage: pnpm convert:imports --table <file.json> [--write] <path>...";

const TableSchema = Schema.Struct({
	package: Schema.String,
	special: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	names: Schema.Record(
		Schema.String,
		Schema.Struct({
			module: Schema.String.check(Schema.isPattern(/^[A-Z][A-Za-z0-9]*$/)),
			member: Schema.NullOr(Schema.String),
			inherited: Schema.optionalKey(Schema.Array(Schema.String)),
		}),
	),
});

/** Where one old name of the package went. */
export interface NewName {
	/** The module that holds it now. */
	readonly module: string;
	/** Its name in the module, or `null` when the old name is now the module's namespace and the class or type in it. */
	readonly member: string | null;
	/** With a `null` member, the statics the class inherits: `SemVer.fields` becomes `SemVer.SemVer.fields`. */
	readonly inherited?: ReadonlyArray<string>;
}

/** The old names of one converted package. */
export interface Table {
	/** The package's name: `@effected/semver`. */
	readonly package: string;
	/** The special entry each module behind one is imported from: `{ "NodeGit": "node" }`. */
	readonly special?: Readonly<Record<string, string>>;
	readonly names: Readonly<Record<string, NewName>>;
}

/** The result of one file: the text to write, the reasons it was refused, and the number of edits made. */
export interface Converted {
	readonly text: string;
	readonly refused: ReadonlyArray<string>;
	readonly edits: number;
}

/** The table in `value`. Throws on a missing or an unknown key. An entry may be written `node` or `./node`. */
export const parseTable = (value: unknown): Table => {
	const { special, ...table } = Schema.decodeUnknownSync(TableSchema, { onExcessProperty: "error" })(value);
	if (special === undefined) return table;
	const entries = Object.entries(special).map(([module, entry]) => [module, entry.replace(/^\.\//, "")]);
	return { ...table, special: Object.fromEntries(entries) };
};

let loaded: typeof ts | undefined;

const loadTypeScript = (): typeof ts => {
	if (loaded === undefined) {
		if (!existsSync(TYPESCRIPT_PATH)) {
			throw new Error(`TypeScript 6.0.3 is not installed at ${TYPESCRIPT_PATH}: run pnpm install.`);
		}
		loaded = createRequire(import.meta.url)(TYPESCRIPT_PATH) as typeof ts;
	}
	return loaded;
};

/**
 * Whether `specifier` is one the package had before its conversion: its root, or a lowercase entry. A path that starts
 * with an uppercase letter is a module, which is already the new form.
 */
const isOldSpecifier = (table: Table, specifier: string): boolean =>
	specifier === table.package ||
	(specifier.startsWith(`${table.package}/`) && /^[a-z][A-Za-z0-9-]*$/.test(specifier.slice(table.package.length + 1)));

/** One old name a file imports. */
interface Binding {
	readonly local: string;
	readonly target: NewName;
	readonly isTypeOnly: boolean;
}

/** One place a file uses an old name. */
interface Use {
	readonly node: ts.Identifier;
	readonly binding: Binding;
}

interface Edit {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

/** The calls on `vi` that take a module's specifier. */
const VI_MODULE_CALLS: ReadonlySet<string> = new Set([
	"doMock",
	"doUnmock",
	"importActual",
	"importMock",
	"mock",
	"unmock",
]);

/** A program of the one file, whose checker binds identifiers and resolves nothing outside the file. */
const programOf = (api: typeof ts, text: string, fileName: string): ts.Program => {
	const options: ts.CompilerOptions = {
		allowJs: true,
		jsx: api.JsxEmit.Preserve,
		noLib: true,
		noResolve: true,
		target: api.ScriptTarget.ESNext,
		types: [],
	};
	const file = api.createSourceFile(fileName, text, api.ScriptTarget.ESNext, true);
	return api.createProgram({
		rootNames: [fileName],
		options,
		host: {
			fileExists: (name) => name === fileName,
			getCanonicalFileName: (name) => name,
			getCurrentDirectory: () => "",
			getDefaultLibFileName: () => "",
			getNewLine: () => "\n",
			getSourceFile: (name) => (name === fileName ? file : undefined),
			readFile: (name) => (name === fileName ? text : undefined),
			useCaseSensitiveFileNames: () => true,
			writeFile: () => undefined,
		},
	});
};

/**
 * `text` with its imports of the table's package moved onto the package's modules, and every use of an old name
 * renamed. A refused file comes back unchanged, with every reason. `fileName` tells TypeScript from JSX and JavaScript.
 */
export const convertSource = (text: string, fileName: string, table: Table): Converted => {
	const untouched: Converted = { text, refused: [], edits: 0 };
	if (!text.includes(table.package)) return untouched;

	const api = loadTypeScript();
	const program = programOf(api, text, fileName);
	const source = program.getSourceFile(fileName);
	if (source === undefined) throw new Error(`${fileName} is not a file TypeScript reads.`);
	const checker = program.getTypeChecker();

	const refusals = new Map<string, number>();
	const refuse = (position: number, reason: string): void => {
		const line = source.getLineAndCharacterOfPosition(position).line + 1;
		refusals.set(`line ${line}: ${reason}`, position);
	};
	const isOld = (node: ts.Node | undefined): boolean =>
		node !== undefined && api.isStringLiteralLike(node) && isOldSpecifier(table, node.text);
	/** `the specifier` as the file writes it, for a reason. */
	const quoted = (node: ts.Node): string => `"${(node as ts.StringLiteralLike).text}"`;

	const statements: Array<ts.ImportDeclaration> = [];
	const bindings = new Map<ts.Node, Binding>();

	const readImport = (statement: ts.ImportDeclaration): void => {
		statements.push(statement);
		const start = statement.getStart(source);
		const from = quoted(statement.moduleSpecifier);
		const clause = statement.importClause;
		if (clause === undefined) {
			refuse(start, `a side-effect import of ${from}`);
			return;
		}
		if (clause.name !== undefined) refuse(start, `a default import of ${from}`);
		const names = clause.namedBindings;
		if (names === undefined) return;
		if (api.isNamespaceImport(names)) {
			refuse(start, `a namespace import of ${from}`);
			return;
		}
		if (/\/[/*]/.test(text.slice(start, statement.moduleSpecifier.getStart(source)))) {
			refuse(start, "a comment inside the import statement, which a rewrite would drop");
		}
		for (const element of names.elements) {
			const name = (element.propertyName ?? element.name).text;
			const target = Object.hasOwn(table.names, name) ? table.names[name] : undefined;
			if (target === undefined) {
				refuse(element.getStart(source), `the table lacks ${name}`);
				continue;
			}
			const isTypeOnly = api.isTypeOnlyImportOrExportDeclaration(element);
			bindings.set(element, { local: element.name.text, target, isTypeOnly });
		}
	};

	for (const statement of source.statements) {
		if (api.isImportDeclaration(statement) && isOld(statement.moduleSpecifier)) readImport(statement);
	}

	const bindingOf = (symbol: ts.Symbol | undefined): Binding | undefined => {
		for (const declaration of symbol?.declarations ?? []) {
			const binding = bindings.get(declaration);
			if (binding !== undefined) return binding;
		}
		return undefined;
	};

	const readCall = (call: ts.CallExpression): void => {
		const [first] = call.arguments;
		if (first === undefined) return;
		const callee = call.expression;
		const start = call.getStart(source);
		if (
			api.isPropertyAccessExpression(callee) &&
			api.isIdentifier(callee.expression) &&
			callee.expression.text === "vi"
		) {
			if (VI_MODULE_CALLS.has(callee.name.text) && isOld(first)) {
				refuse(start, `vi.${callee.name.text} of ${quoted(first)}`);
			}
			if (callee.name.text === "spyOn" && api.isIdentifier(first)) {
				if (bindingOf(checker.getSymbolAtLocation(first))?.target.member === null) {
					refuse(start, `vi.spyOn of ${first.text}, whose members are now module exports`);
				}
			}
			return;
		}
		if (!isOld(first)) return;
		if (callee.kind === api.SyntaxKind.ImportKeyword) refuse(start, `an import() of ${quoted(first)}`);
		if (api.isIdentifier(callee) && callee.text === "require") refuse(start, `a require of ${quoted(first)}`);
	};

	const uses: Array<Use> = [];

	const readIdentifier = (node: ts.Identifier): void => {
		const symbol = api.isShorthandPropertyAssignment(node.parent)
			? checker.getShorthandAssignmentValueSymbol(node.parent)
			: checker.getSymbolAtLocation(node);
		const binding = bindingOf(symbol);
		if (binding === undefined) return;
		if (binding.target.member === null) {
			const { parent } = node;
			const twoPlaces = "and its members are now in two places";
			if (api.isVariableDeclaration(parent) && parent.initializer === node && api.isObjectBindingPattern(parent.name)) {
				refuse(node.getStart(source), `${binding.local} is destructured, ${twoPlaces}`);
				return;
			}
			if (
				api.isElementAccessExpression(parent) &&
				parent.expression === node &&
				!api.isStringLiteralLike(parent.argumentExpression)
			) {
				refuse(node.getStart(source), `${binding.local} is read by a computed key, ${twoPlaces}`);
				return;
			}
		}
		uses.push({ node, binding });
	};

	const visit = (node: ts.Node): void => {
		if (api.isImportDeclaration(node)) return;
		if (api.isExportDeclaration(node)) {
			if (node.moduleSpecifier !== undefined) {
				if (isOld(node.moduleSpecifier)) {
					refuse(node.getStart(source), `a re-export of ${quoted(node.moduleSpecifier)}`);
				}
			} else if (node.exportClause !== undefined && api.isNamedExports(node.exportClause)) {
				for (const element of node.exportClause.elements) {
					const binding = bindingOf(checker.getExportSpecifierLocalTargetSymbol(element));
					if (binding !== undefined) refuse(element.getStart(source), `a re-export of ${binding.local}`);
				}
			}
			return;
		}
		if (api.isExternalModuleReference(node) && isOld(node.expression)) {
			refuse(node.getStart(source), `a require of ${quoted(node.expression)}`);
		}
		if (api.isImportTypeNode(node) && api.isLiteralTypeNode(node.argument) && isOld(node.argument.literal)) {
			refuse(node.getStart(source), `an import() of ${quoted(node.argument.literal)}`);
		}
		if (api.isModuleDeclaration(node) && isOld(node.name)) {
			refuse(node.getStart(source), `a module augmentation of ${quoted(node.name)}`);
		}
		if (api.isCallExpression(node)) readCall(node);
		if (api.isIdentifier(node)) readIdentifier(node);
		api.forEachChild(node, visit);
	};
	visit(source);

	// A file that never imports the package the old way is not this tool's to judge, whatever else is wrong with it.
	if (statements.length === 0 && refusals.size === 0) return untouched;
	const [syntaxError] = program.getSyntacticDiagnostics(source);
	if (syntaxError !== undefined) {
		const { line } = source.getLineAndCharacterOfPosition(syntaxError.start);
		const message = api.flattenDiagnosticMessageText(syntaxError.messageText, " ");
		return { text, refused: [`line ${line + 1}: ${message}`], edits: 0 };
	}

	/** Refuses when `module`, read at `at`, would be some other binding than an import this rewrite removes. */
	const checkFree = (module: string, at: ts.Node): void => {
		const meaning = api.SymbolFlags.Value | api.SymbolFlags.Type | api.SymbolFlags.Namespace | api.SymbolFlags.Alias;
		const taken = checker.getSymbolsInScope(at, meaning).find(({ name }) => name === module);
		const declaration = taken?.declarations?.[0];
		if (declaration === undefined || bindings.has(declaration)) return;
		refuse(declaration.getStart(source), `${module} is already bound`);
	};
	for (const { target } of bindings.values()) checkFree(target.module, source);
	for (const { node, binding } of uses) checkFree(binding.target.module, node);

	if (refusals.size > 0) {
		const refused = [...refusals].sort(([, a], [, b]) => a - b).map(([reason]) => reason);
		return { text, refused, edits: 0 };
	}

	/** The member read off a use (`X.member`, `X["member"]`, the type `X.Member`), or `undefined` for any other use. */
	const memberReadOff = (node: ts.Identifier): string | undefined => {
		const { parent } = node;
		if (api.isPropertyAccessExpression(parent) && parent.expression === node) return parent.name.text;
		if (api.isQualifiedName(parent) && parent.left === node) return parent.right.text;
		if (api.isElementAccessExpression(parent) && parent.expression === node) {
			return api.isStringLiteralLike(parent.argumentExpression) ? parent.argumentExpression.text : undefined;
		}
		return undefined;
	};

	const newNameOf = ({ node, binding: { target } }: Use): string => {
		if (target.member !== null) return `${target.module}.${target.member}`;
		const member = memberReadOff(node);
		const isOnNamespace = member !== undefined && !(target.inherited ?? []).includes(member);
		return isOnNamespace ? target.module : `${target.module}.${target.module}`;
	};

	/** Whether a use is erased with the types, so that an `import type` can serve it. */
	const isTypeUse = (node: ts.Identifier): boolean => {
		let name: ts.Node = node;
		while (
			(api.isQualifiedName(name.parent) && name.parent.left === name) ||
			(api.isPropertyAccessExpression(name.parent) && name.parent.expression === name)
		) {
			name = name.parent;
		}
		const { parent } = name;
		if (!api.isExpressionWithTypeArguments(parent)) return api.isTypeNode(parent);
		// `extends` on a class runs; `implements` and an interface's `extends` do not. Outside a clause it is `f<A>`.
		return (
			api.isHeritageClause(parent.parent) &&
			(parent.parent.token === api.SyntaxKind.ImplementsKeyword || api.isInterfaceDeclaration(parent.parent.parent))
		);
	};

	const used = new Set(uses.map(({ binding }) => binding));
	const valueModules = new Set([
		...uses.filter(({ node }) => !isTypeUse(node)).map(({ binding }) => binding.target.module),
		...[...bindings.values()]
			.filter((binding) => !used.has(binding) && !binding.isTypeOnly)
			.map(({ target }) => target.module),
	]);

	/** The new import statements: one per module, in the order the file first named it, and one per special entry. */
	const importLines = (): string => {
		const modules = [...new Set([...bindings.values()].map(({ target }) => target.module))];
		const entryOf = (module: string): string | undefined =>
			table.special !== undefined && Object.hasOwn(table.special, module) ? table.special[module] : undefined;
		const lines = modules
			.filter((module) => entryOf(module) === undefined)
			.map((module) => {
				const type = valueModules.has(module) ? "" : "type ";
				return `import ${type}* as ${module} from "${table.package}/${module}";`;
			});
		for (const entry of new Set(modules.map(entryOf))) {
			if (entry === undefined) continue;
			const behind = modules.filter((module) => entryOf(module) === entry);
			const isErased = behind.every((module) => !valueModules.has(module));
			const names = behind.map((module) => (isErased || valueModules.has(module) ? module : `type ${module}`));
			lines.push(`import ${isErased ? "type " : ""}{ ${names.join(", ")} } from "${table.package}/${entry}";`);
		}
		return lines.join("\n");
	};

	const edits: Array<Edit> = uses.map((use) => {
		const start = use.node.getStart(source);
		const key = api.isShorthandPropertyAssignment(use.node.parent) ? `${use.node.text}: ` : "";
		return { start, end: use.node.end, text: key + newNameOf(use) };
	});
	statements.forEach((statement, index) => {
		const start = statement.getStart(source);
		const lines = index === 0 ? importLines() : "";
		// A statement that leaves nothing behind takes its line with it, unless a comment follows on that line.
		const rest = lines === "" ? (/^[ \t]*\r?\n/.exec(text.slice(statement.end))?.[0].length ?? 0) : 0;
		edits.push({ start, end: statement.end + rest, text: lines });
	});

	let rewritten = text;
	for (const edit of edits.sort((a, b) => b.start - a.start)) {
		rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end);
	}
	return { text: rewritten, refused: [], edits: edits.length };
};

/** The scripts under `paths`, repo-relative: declaration files are generated, so they are left out. */
const scriptsUnder = (paths: ReadonlyArray<string>): ReadonlyArray<string> => {
	const pathspecs = paths.map((path) => {
		const absolute = resolve(path);
		const inRoot = relative(ROOT, absolute);
		if (inRoot.startsWith("..") || isAbsolute(inRoot)) throw new Error(`${path} is outside the repository.`);
		if (!existsSync(absolute)) throw new Error(`${path} does not exist.`);
		return `:(literal)${inRoot === "" ? "." : inRoot}`;
	});
	return workingFiles(ROOT, pathspecs).filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !/\.d\.[cm]?ts$/.test(file));
};

const main = (): void => {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: { table: { type: "string" }, write: { type: "boolean", default: false } },
	});
	if (values.table === undefined || positionals.length === 0) throw new Error(USAGE);
	const table = parseTable(JSON.parse(readFileSync(values.table, "utf8")));

	const rewritten: Array<string> = [];
	const untouched: Array<string> = [];
	const refused: Array<string> = [];
	const files = scriptsUnder(positionals);
	// Not `\b`, which would end a name at a dash: `@effected/npm` is not in `@effected/npm-registry`.
	const mention = new RegExp(`${RegExp.escape(table.package)}(?![\\w-]|/[A-Z])`);
	for (const file of files) {
		const path = join(ROOT, file);
		const text = readFileSync(path, "utf8");
		const result = convertSource(text, file, table);
		if (result.refused.length > 0) {
			refused.push(file, ...result.refused.map((reason) => `  ${reason}`));
		} else if (result.edits > 0) {
			rewritten.push(`${file} (${result.edits} edits)`);
			if (values.write) writeFileSync(path, result.text);
		} else if (mention.test(text)) {
			untouched.push(file);
		}
	}

	const refusedCount = refused.filter((line) => !line.startsWith("  ")).length;
	const section = (title: string, count: number, lines: ReadonlyArray<string>): void => {
		console.log(`${title}: ${count}`);
		for (const line of lines) console.log(`  ${line}`);
	};
	console.log(`${files.length} files read, ${rewritten.length + refusedCount} listed: they import ${table.package}.`);
	section(values.write ? "rewritten" : "to rewrite (pass --write)", rewritten.length, rewritten);
	section("untouched, the name is in a string or a comment only", untouched.length, untouched);
	section("refused, convert by hand", refusedCount, refused);
	if (refusedCount > 0) process.exitCode = 1;
};

if (import.meta.main) {
	try {
		main();
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}
