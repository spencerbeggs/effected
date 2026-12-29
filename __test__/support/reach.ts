/**
 * The import edges the root structural tests share, and the walk that follows them from an entry, through relative
 * imports and kit packages. A third-party package is reported and never followed.
 *
 * @remarks
 * Edges are read from tokens, so a specifier a comment or a string quotes is none. A type-only statement is erased, so
 * it is none either, as is a type query (`typeof import("x")`, `import("x").T`). A `type` written on each name
 * (`import { type A }`) erases the names and keeps the load under `verbatimModuleSyntax`.
 *
 * A bare `require("x")` call is out of scope: in ESM it needs a `require` made by `node:module`, which the walk reports.
 * A specifier computed at run time is not read either.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { SyntaxKind } from "typescript/ast";
import { ROOT } from "./package-counts.js";
import type { KitPackage } from "./packages.js";
import { MODULE_NAME, kitPackages } from "./packages.js";
import type { Token } from "./tokenize.js";
import { tokenize } from "./tokenize.js";

/** Tokens no `import … from` or `export … from` clause holds: reaching one means the statement is something else. */
const ENDS_CLAUSE: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.OpenParenToken,
	SyntaxKind.DotToken,
	SyntaxKind.EqualsToken,
	SyntaxKind.ColonToken,
	SyntaxKind.SemicolonToken,
	SyntaxKind.ImportKeyword,
	SyntaxKind.ExportKeyword,
]);

/** What may follow `import("x").` when the call runs: any other name makes it a type query. */
const PROMISE_MEMBERS: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

/** Whether the tokens between `import` or `export` and its specifier open with `type`, so the statement is erased. */
const isErased = (clause: ReadonlyArray<Token>): boolean => {
	const [first, second] = clause;
	// `import type from "x"` and `import type, { a } from "x"` bind a value named `type`.
	return first?.kind === SyntaxKind.TypeKeyword && clause.length > 2 && second?.kind !== SyntaxKind.CommaToken;
};

/** The specifier of the `import("x")` whose `import` keyword is at `start`, and whether it is a type query. */
const dynamicSpecifier = (
	tokens: ReadonlyArray<Token>,
	start: number,
): { readonly specifier: string; readonly erased: boolean } | undefined => {
	const [open, literal, close, dot, member] = tokens.slice(start + 1, start + 6);
	if (open?.kind !== SyntaxKind.OpenParenToken) return undefined;
	if (literal?.kind !== SyntaxKind.StringLiteral && literal?.kind !== SyntaxKind.NoSubstitutionTemplateLiteral) {
		return undefined;
	}
	// A comma starts the import options; anything else builds the specifier from the literal.
	if (close?.kind !== SyntaxKind.CloseParenToken && close?.kind !== SyntaxKind.CommaToken) return undefined;
	const erased =
		tokens[start - 1]?.kind === SyntaxKind.TypeOfKeyword ||
		(dot?.kind === SyntaxKind.DotToken && !PROMISE_MEMBERS.has(member?.value ?? ""));
	return { specifier: literal.value, erased };
};

/** The specifier of `import x = require("x")` whose name follows the token at `start`. */
const requiredSpecifier = (tokens: ReadonlyArray<Token>, start: number): string | undefined => {
	const [name, equals, call, open, literal] = tokens.slice(start + 1, start + 6);
	if (name === undefined || equals?.kind !== SyntaxKind.EqualsToken) return undefined;
	if (call?.kind !== SyntaxKind.RequireKeyword || open?.kind !== SyntaxKind.OpenParenToken) return undefined;
	return literal?.kind === SyntaxKind.StringLiteral ? literal.value : undefined;
};

/** A specifier a file names, as written. */
interface Written {
	readonly specifier: string;
	/** Whether it is an `import("x")`, a type query included. */
	readonly dynamic: boolean;
	/** Whether the statement or the query is for types alone, so nothing of it is left at run time. */
	readonly erased: boolean;
}

/** Every specifier `text` names in an import, a re-export or an `import()` of a string literal, in source order. */
const specifiersIn = (text: string): ReadonlyArray<Written> => {
	const tokens = tokenize(text);
	const specifiers: Array<Written> = [];
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ImportKeyword && token.kind !== SyntaxKind.ExportKeyword) return;
		if (token.kind === SyntaxKind.ImportKeyword) {
			const queried = dynamicSpecifier(tokens, start);
			if (queried !== undefined) specifiers.push({ ...queried, dynamic: true });
			// `import type = require("x")` binds a value named `type`; with anything else after `type` it is erased.
			const value = requiredSpecifier(tokens, start);
			const type =
				tokens[start + 1]?.kind === SyntaxKind.TypeKeyword ? requiredSpecifier(tokens, start + 1) : undefined;
			const required = value ?? type;
			if (required !== undefined) {
				specifiers.push({ specifier: required, dynamic: false, erased: value === undefined });
			}
		}
		for (let at = start + 1; at < tokens.length; at++) {
			const next = tokens[at];
			if (next === undefined || ENDS_CLAUSE.has(next.kind)) return;
			if (next.kind !== SyntaxKind.StringLiteral) continue;
			const sideEffect = token.kind === SyntaxKind.ImportKeyword && at === start + 1;
			// A quoted name in the list (`{ a as "b-c" }`) is no specifier: `from` comes before that one.
			if (!sideEffect && tokens[at - 1]?.kind !== SyntaxKind.FromKeyword) continue;
			specifiers.push({ specifier: next.value, dynamic: false, erased: isErased(tokens.slice(start + 1, at)) });
			return;
		}
	});
	return specifiers;
};

/**
 * The specifiers `text` loads at run time, as written, in source order: each import and re-export it loads as it
 * starts, and with `dynamic`, each `import()` of a string literal.
 */
export const loadedSpecifiers = (text: string, options: { readonly dynamic: boolean }): ReadonlyArray<string> =>
	specifiersIn(text).flatMap(({ specifier, dynamic, erased }) =>
		erased || (dynamic && !options.dynamic) ? [] : [specifier],
	);

/** Every specifier `text` names, those named for types alone included, in source order. */
export const writtenSpecifiers = (text: string): ReadonlyArray<string> =>
	specifiersIn(text).map(({ specifier }) => specifier);

/** Whether `file` is a source module, which has edges of its own. */
export const isModule = (file: string): boolean => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file);

/** Every source file under `dir`, however deep, in path order, none when there is no such folder. */
export const sourceFiles = (dir: string): ReadonlyArray<string> => {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => join(entry.parentPath, entry.name))
		.filter(isModule)
		.sort();
};

/** A file named as a module of a converted package is, and that name without its extension. */
export interface ModuleFile {
	readonly name: string;
	readonly file: string;
}

/** The module files directly in `dir`, by absolute path and in name order, none when there is no such folder. */
export const moduleFiles = (dir: string): ReadonlyArray<ModuleFile> => {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => entry.name)
		.sort()
		.flatMap((file) => {
			const name = /^(.+)\.tsx?$/.exec(file)?.[1] ?? "";
			return MODULE_NAME.test(name) ? [{ name, file: join(dir, file) }] : [];
		});
};

/** The paths a relative specifier written as `path` may name, a `.js` or `.jsx` one standing for its source. */
export const sourceCandidates = (path: string): ReadonlyArray<string> => [
	path,
	path.replace(/js$/, "ts"),
	path.replace(/js$/, "tsx"),
	path.replace(/jsx$/, "tsx"),
];

/** A bare specifier an entry reaches, with the files that lead to it: the entry first, the importing file last. */
export interface Reached {
	readonly specifier: string;
	readonly via: ReadonlyArray<string>;
	/** One such chain for each file that imports it, `via` first. */
	readonly chains: ReadonlyArray<ReadonlyArray<string>>;
	/** Whether it names a kit module its package closes with `null`, or one the build publishes no key for. */
	readonly refused: boolean;
}

export interface ReachOptions {
	/** Whether an `@effected/<pkg>[/<subpath>]` import continues into the file that package's `exports` names. */
	readonly followKit: boolean;
	/** The tree whose `packages/` holds the kit packages to follow: the repository unless a fixture tree is named. */
	readonly root?: string;
}

/** Whether the build writes the pattern `key` out as one key per module file, as it does `"./*": "./src/*.ts"`. */
const isSourceWildcard = (key: string, value: unknown): boolean =>
	/^\.\/(?:[^*]+\/)?\*$/.test(key) && typeof value === "string" && /^\.\/(?:[^*]+\/)?\*\.tsx?$/.test(value);

/** A name the build publishes by source wildcard: a file directly in the directory, starting with an uppercase letter. */
const WILDCARD_NAME = /^\p{Lu}[^/]*$/u;

/** What a conditions object resolves to, through its `import` condition, else its `default`; any other value is kept. */
const conditionTarget = (value: unknown): unknown => {
	if (value === null || typeof value !== "object") return value;
	const conditions = value as { readonly import?: unknown; readonly default?: unknown };
	return conditionTarget(conditions.import === undefined ? conditions.default : conditions.import);
};

/**
 * The target `exports` gives `key`: its own entry, else the `*` pattern with the longest prefix that matches, a tie
 * going to the longer pattern as Node has it. `null` closes the key, and `undefined` means nothing names it. A target
 * is a string, `null`, or a conditions object that {@link conditionTarget} resolves.
 *
 * @remarks
 * A source wildcard answers `null` for a name the build would not publish, though the workspace link resolves it: the
 * `*` spans `/` in Node, and the bundler's `expandWildcardExports` takes only {@link WILDCARD_NAME}.
 */
const exportTarget = (exports: Readonly<Record<string, unknown>>, key: string): string | null | undefined => {
	let target = exports[key];
	if (target === undefined) {
		const [pattern] = Object.keys(exports)
			.filter((each) => {
				const [prefix = "", suffix] = each.split("*");
				return suffix !== undefined && key.length >= each.length && key.startsWith(prefix) && key.endsWith(suffix);
			})
			.sort((a, b) => b.indexOf("*") - a.indexOf("*") || b.length - a.length);
		if (pattern === undefined) return undefined;
		const [prefix = "", suffix = ""] = pattern.split("*");
		const value = conditionTarget(exports[pattern]);
		const match = key.slice(prefix.length, key.length - suffix.length);
		if (isSourceWildcard(pattern, value) && !WILDCARD_NAME.test(match)) return null;
		target = typeof value === "string" ? value.replaceAll("*", match) : value;
	}
	const resolved = conditionTarget(target);
	return resolved === null || typeof resolved === "string" ? resolved : undefined;
};

/**
 * Resolves an `@effected/` specifier to the source file the workspace link loads, `null` when its package does not
 * publish it, `undefined` when it names no file.
 */
const kitTarget = (root: string): ((specifier: string) => string | null | undefined) => {
	const packages = new Map(kitPackages(root).map((pkg) => [pkg.name, pkg]));
	return (specifier) => {
		const [scope, name, ...rest] = specifier.split("/");
		const pkg = packages.get(`${scope}/${name}`);
		const exports = pkg?.manifest.exports as Readonly<Record<string, unknown>> | undefined;
		const target = exports === undefined ? undefined : exportTarget(exports, [".", ...rest].join("/"));
		if (target === null) return null;
		const file = pkg !== undefined && target !== undefined ? join(pkg.dir, target) : undefined;
		return file !== undefined && existsSync(file) ? file : undefined;
	};
};

/** {@link kitTarget}, throwing on a specifier that names no file. */
const kitResolver = (root: string): ((specifier: string, importer: string) => string | null) => {
	const targetOf = kitTarget(root);
	return (specifier, importer) => {
		const target = targetOf(specifier);
		if (target === undefined) throw new Error(`${importer} imports ${specifier}, which resolves to nothing`);
		return target;
	};
};

/** Whether a package never reaches a registry: it is private and nothing publishes it with public access. */
const isUnpublished = ({ manifest }: KitPackage): boolean =>
	manifest.private === true &&
	(manifest.publishConfig as { readonly access?: unknown } | undefined)?.access !== "public";

/** The one unpublished package each named importer may still name in `src/`, each with why. Never add one. */
const MAY_NAME_UNPUBLISHED: ReadonlyMap<string, { readonly target: string; readonly reason: string }> = new Map([
	["@effected/plugin", { target: "@effected/testing", reason: "the plugin inlines the test kit into its own build" }],
]);

/**
 * Each `@effected/` specifier a source file of `pkg` names that its package does not publish, or that resolves to
 * nothing, one message for each file and specifier. Kit packages are read from the `packages/` that holds `pkg`.
 *
 * @remarks
 * No package may name another that is never published, but for the importers {@link MAY_NAME_UNPUBLISHED} lists, each
 * for its one target.
 */
export const kitSpecifierProblems = (pkg: KitPackage): ReadonlyArray<string> => {
	const root = resolve(pkg.dir, "..", "..");
	const targetOf = kitTarget(root);
	const unpublished = new Set(
		kitPackages(root)
			.filter(isUnpublished)
			.map(({ name }) => name),
	);
	return sourceFiles(join(pkg.dir, "src")).flatMap((file) => {
		const named = new Set(writtenSpecifiers(readFileSync(file, "utf8")));
		return [...named].flatMap((specifier) => {
			if (!specifier.startsWith("@effected/")) return [];
			const owner = specifier.split("/").slice(0, 2).join("/");
			const from = relative(pkg.dir, file).split(sep).join("/");
			const excepted = MAY_NAME_UNPUBLISHED.get(pkg.name)?.target === owner;
			if (unpublished.has(owner) && owner !== pkg.name && !excepted) {
				return [`${pkg.name}: ${from} imports ${specifier}, but ${owner} is not published`];
			}
			const target = targetOf(specifier);
			if (typeof target === "string") return [];
			const why = target === null ? "which its package does not publish" : "which resolves to nothing";
			return [`${pkg.name}: ${from} imports ${specifier}, ${why}`];
		});
	});
};

/**
 * Every bare specifier the runtime import graph of `entry` reaches, each once, with a shortest chain of files to it.
 * Relative imports are followed, and with `followKit`, kit ones. An import that resolves to nothing throws.
 */
export const reach = (entry: string, options: ReachOptions): ReadonlyArray<Reached> => {
	const resolveKit = options.followKit ? kitResolver(options.root ?? ROOT) : undefined;
	const found = new Map<string, Reached & { readonly chains: Array<ReadonlyArray<string>> }>();
	const start = resolve(entry);
	const chains = new Map<string, ReadonlyArray<string>>([[start, [start]]]);
	// Breadth first, so the first chain to a file or a specifier is a shortest one. A Map yields what is added to it
	// while it is read, so it is the queue.
	for (const [file, via] of chains) {
		const follow = (target: string): void => {
			if (isModule(target) && !chains.has(target)) chains.set(target, [...via, target]);
		};
		for (const specifier of loadedSpecifiers(readFileSync(file, "utf8"), { dynamic: true })) {
			if (specifier.startsWith(".")) {
				const target = sourceCandidates(resolve(dirname(file), specifier)).find((path) => existsSync(path));
				if (target === undefined) throw new Error(`${file} imports ${specifier}, which names no file`);
				follow(target);
				continue;
			}
			const target = specifier.startsWith("@effected/") ? resolveKit?.(specifier, file) : undefined;
			const known = found.get(specifier);
			if (known === undefined) found.set(specifier, { specifier, via, chains: [via], refused: target === null });
			else if (!known.chains.includes(via)) known.chains.push(via);
			if (typeof target === "string") follow(target);
		}
	}
	return [...found.values()];
};

/** Dependencies too large to load for a consumer who did not ask for them, whatever a manifest says of them. */
export const HEAVY: ReadonlyArray<string> = ["typescript"];

/** A dependency `pkg` may not load from its main entry, reached through `specifier` by the files of `via`. */
export interface Denied {
	readonly specifier: string;
	readonly dependency: string;
	readonly kind: "optional peer" | "heavy dependency";
	readonly via: ReadonlyArray<string>;
}

const optionalPeers = (pkg: KitPackage): ReadonlySet<string> => {
	const meta = (pkg.manifest.peerDependenciesMeta ?? {}) as Readonly<Record<string, { readonly optional?: boolean }>>;
	return new Set(Object.keys(meta).filter((name) => meta[name]?.optional === true));
};

/** What `pkg` declares it cannot do without: its dependencies and the peers it does not mark optional. */
const required = (pkg: KitPackage): ReadonlySet<string> => {
	const optional = optionalPeers(pkg);
	const { dependencies, peerDependencies } = pkg.manifest as {
		readonly dependencies?: Readonly<Record<string, string>>;
		readonly peerDependencies?: Readonly<Record<string, string>>;
	};
	const peers = Object.keys(peerDependencies ?? {}).filter((name) => !optional.has(name));
	return new Set([...Object.keys(dependencies ?? {}), ...peers]);
};

/** The package a bare specifier names, its subpath dropped. */
const dependencyOf = (specifier: string): string =>
	specifier
		.split("/")
		.slice(0, specifier.startsWith("@") ? 2 : 1)
		.join("/");

/**
 * Each specifier `entry` reaches that names a heavy dependency, an optional peer of `pkg`, or an optional peer of the
 * kit package whose file imports it. The last is excused when `pkg`, or a kit package earlier on the chain, requires
 * it. Kit packages are read from the `packages/` that holds `pkg`.
 *
 * @remarks
 * A chain is judged per importing file, and each has one shortest chain, so a second route to the same file is not.
 */
export const deniedReach = (pkg: KitPackage, entry: string): ReadonlyArray<Denied> => {
	const root = resolve(pkg.dir, "..", "..");
	const owners = kitPackages(root).map((each) => ({
		prefix: `${each.dir}${sep}`,
		optional: optionalPeers(each),
		required: required(each),
	}));
	const ownerOf = (file: string) => owners.find(({ prefix }) => file.startsWith(prefix));
	const own = optionalPeers(pkg);
	const ownRequired = required(pkg);
	const optionalFor = (dependency: string, chain: ReadonlyArray<string>): boolean => {
		if (own.has(dependency)) return true;
		const importer = ownerOf(chain[chain.length - 1] ?? "");
		if (importer?.optional.has(dependency) !== true || ownRequired.has(dependency)) return false;
		return !chain.some((file) => {
			const owner = ownerOf(file);
			return owner !== importer && owner?.required.has(dependency) === true;
		});
	};
	return reach(entry, { followKit: true, root }).flatMap(({ specifier, chains }): ReadonlyArray<Denied> => {
		const dependency = dependencyOf(specifier);
		if (HEAVY.includes(dependency)) {
			return [{ specifier, dependency, kind: "heavy dependency", via: chains[0] ?? [] }];
		}
		const via = chains.find((chain) => optionalFor(dependency, chain));
		return via === undefined ? [] : [{ specifier, dependency, kind: "optional peer", via }];
	});
};

/** A module file `"./*"` publishes: the file's name in `src/`, and that name without its extension. */
export interface PublishedModule {
	readonly name: string;
	readonly file: string;
}

/**
 * The modules the `"./*"` export of `pkg` publishes, by the rule of the bundler's `expandWildcardExports`: each file
 * directly in `src/` that has the wildcard's extension and starts with an uppercase letter, declaration files and tests
 * aside. A file whose own subpath another key closes or answers with another file is none.
 */
export const publishedModules = (pkg: KitPackage): ReadonlyArray<PublishedModule> => {
	const exports = (pkg.manifest.exports ?? {}) as Readonly<Record<string, unknown>>;
	return readdirSync(join(pkg.dir, "src"), { withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => entry.name)
		.sort()
		.flatMap((file) => {
			const name = /^(\p{Lu}.*)\.tsx?$/u.exec(file)?.[1];
			if (name === undefined || /\.(?:d|test)$/.test(name)) return [];
			return exportTarget(exports, `./${name}`) === `./src/${file}` ? [{ name, file }] : [];
		});
};

/**
 * The modules of `pkg` its index must leave out, to be imported by subpath: each published module whose own graph
 * reaches a denied dependency.
 */
export const subpathOnlyModules = (pkg: KitPackage): ReadonlyArray<string> =>
	publishedModules(pkg)
		.filter(({ file }) => deniedReach(pkg, join(pkg.dir, "src", file)).length > 0)
		.map(({ name }) => name);
