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
import { dirname, join, resolve, sep } from "node:path";
import { SyntaxKind } from "typescript/ast";
import { ROOT } from "./package-counts.js";
import type { KitPackage } from "./packages.js";
import { kitPackages } from "./packages.js";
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

/** The specifier of the `import("x")` call whose `import` keyword is at `start`, unless it is a type query. */
const dynamicSpecifier = (tokens: ReadonlyArray<Token>, start: number): string | undefined => {
	const [open, literal, close, dot, member] = tokens.slice(start + 1, start + 6);
	if (open?.kind !== SyntaxKind.OpenParenToken) return undefined;
	if (literal?.kind !== SyntaxKind.StringLiteral && literal?.kind !== SyntaxKind.NoSubstitutionTemplateLiteral) {
		return undefined;
	}
	// A comma starts the import options; anything else builds the specifier from the literal.
	if (close?.kind !== SyntaxKind.CloseParenToken && close?.kind !== SyntaxKind.CommaToken) return undefined;
	if (tokens[start - 1]?.kind === SyntaxKind.TypeOfKeyword) return undefined;
	if (dot?.kind === SyntaxKind.DotToken && !PROMISE_MEMBERS.has(member?.value ?? "")) return undefined;
	return literal.value;
};

/** The specifier of `import x = require("x")` whose `import` keyword is at `start`, unless it imports types. */
const requiredSpecifier = (tokens: ReadonlyArray<Token>, start: number): string | undefined => {
	// `import type = require("x")` binds a value named `type`; with anything else after `type` it is erased.
	const [name, equals, call, open, literal] = tokens.slice(start + 1, start + 6);
	if (name === undefined || equals?.kind !== SyntaxKind.EqualsToken) return undefined;
	if (call?.kind !== SyntaxKind.RequireKeyword || open?.kind !== SyntaxKind.OpenParenToken) return undefined;
	return literal?.kind === SyntaxKind.StringLiteral ? literal.value : undefined;
};

/**
 * The specifiers `text` loads at run time, as written, in source order: each import and re-export it loads as it
 * starts, and with `dynamic`, each `import()` of a string literal.
 */
export const loadedSpecifiers = (text: string, options: { readonly dynamic: boolean }): ReadonlyArray<string> => {
	const tokens = tokenize(text);
	const specifiers: Array<string> = [];
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ImportKeyword && token.kind !== SyntaxKind.ExportKeyword) return;
		if (options.dynamic && token.kind === SyntaxKind.ImportKeyword) {
			const specifier = dynamicSpecifier(tokens, start);
			if (specifier !== undefined) specifiers.push(specifier);
		}
		if (token.kind === SyntaxKind.ImportKeyword) {
			const specifier = requiredSpecifier(tokens, start);
			if (specifier !== undefined) specifiers.push(specifier);
		}
		for (let at = start + 1; at < tokens.length; at++) {
			const next = tokens[at];
			if (next === undefined || ENDS_CLAUSE.has(next.kind)) return;
			if (next.kind !== SyntaxKind.StringLiteral) continue;
			const sideEffect = token.kind === SyntaxKind.ImportKeyword && at === start + 1;
			// A quoted name in the list (`{ a as "b-c" }`) is no specifier: `from` comes before that one.
			if (!sideEffect && tokens[at - 1]?.kind !== SyntaxKind.FromKeyword) continue;
			if (!isErased(tokens.slice(start + 1, at))) specifiers.push(next.value);
			return;
		}
	});
	return specifiers;
};

/** Whether `file` is a source module, which has edges of its own. */
export const isModule = (file: string): boolean => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file);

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

/**
 * The target `exports` gives `key`: its own entry, else the `*` pattern with the longest prefix that matches, a tie
 * going to the longer pattern as Node has it. `null` closes the key, and `undefined` means nothing names it. Source
 * manifests write each target as a string or `null`.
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
		const value = exports[pattern];
		const match = key.slice(prefix.length, key.length - suffix.length);
		if (isSourceWildcard(pattern, value) && !WILDCARD_NAME.test(match)) return null;
		target = typeof value === "string" ? value.replaceAll("*", match) : value;
	}
	return target === null || typeof target === "string" ? target : undefined;
};

/**
 * Resolves an `@effected/` specifier to the source file the workspace link loads, `null` when its package does not
 * publish it. A specifier that resolves to no file throws.
 */
const kitResolver = (root: string): ((specifier: string, importer: string) => string | null) => {
	const packages = new Map(kitPackages(root).map((pkg) => [pkg.name, pkg]));
	return (specifier, importer) => {
		const [scope, name, ...rest] = specifier.split("/");
		const pkg = packages.get(`${scope}/${name}`);
		const exports = pkg?.manifest.exports as Readonly<Record<string, unknown>> | undefined;
		const target = exports === undefined ? undefined : exportTarget(exports, [".", ...rest].join("/"));
		if (target === null) return null;
		const file = pkg !== undefined && target !== undefined ? join(pkg.dir, target) : undefined;
		if (file === undefined || !existsSync(file)) {
			throw new Error(`${importer} imports ${specifier}, which resolves to nothing`);
		}
		return file;
	};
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
