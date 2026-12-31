/**
 * What a consumer of one member of a kit package pays, held to a budget (`pnpm bundle:budgets`).
 *
 * @remarks
 * Each budget in `lib/configs/bundle-budgets.json` names one member. {@link measure} writes a consumer that imports
 * that member alone from the package's built output, bundles it, and counts the minified bytes with `effect`
 * external. `__test__/bundle-budgets.test.ts` fails when a size passes its budget, or when a bundle holds one of the
 * strings the budget lists under `absent` for that bundler, which belong to code the member does not use. The list is
 * per bundler because esbuild keeps every member of a namespace reached through `export * as`, so a package-root
 * consumer can only be held to it under rolldown. A budget marked `importFree` also asserts that its bundles hold no
 * import at all, for a member whose package declares a dependency that never reaches its output.
 *
 * The consumer's `node_modules` holds a link to the build of the package and of every kit package it depends on,
 * which is what an install gives it. The workspace's own links resolve to `src`, so a missing build is an error.
 *
 * rolldown is resolved from `packages/bundler`, which declares it; the root does not.
 * Budgets are per bundler, because the two drop unused code and minify by different rules: esbuild keeps an unused
 * class whose member has a computed key (okf/measurements/esbuild-keeps-unused-schema-classes.md). Neither number is
 * always the larger.
 *
 * A budget is seeded 500 to 1,000 bytes above its measured size, on a multiple of 500. Plain rounding up left as
 * little as 13 bytes, and a gate that trips on a reworded message teaches people to raise it without looking.
 *
 * `--write` prints old and new for each budget. It leaves one alone while its headroom is within that band, so a
 * second run changes nothing, and a size that shrank lowers its budget only once the headroom passes 1,000 bytes.
 * A new entry starts at 0.
 *
 * A consumer gets `effect` and the kit packages alone, so a budget for a package with a third-party runtime
 * dependency fails as unresolved.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import { build as esbuild } from "esbuild";
import { buildCommand, kitClosure, manifestReader, packageDir } from "./test-builds.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const BUDGETS_FILE = "lib/configs/bundle-budgets.json";

/** The bytes budgets are multiples of, and the least headroom one is seeded with; twice this is the most. */
const STEP = 500;

/** The bundlers every budget holds a number for. */
export const BUNDLERS = ["rolldown", "esbuild"] as const;

export type Bundler = (typeof BUNDLERS)[number];

/** The most a consumer of one member may weigh, in minified bytes with `effect` external. */
export interface Budget {
	/** The package's name: `@effected/files`. */
	readonly package: string;
	/** The `exports` key the consumer imports: `.` or `./Name`. */
	readonly entry: string;
	/** The export the consumer uses, or a static of it: `AtomicFile.write`. */
	readonly member: string;
	/** A string literal of the member's own code, which minifying keeps and dropping the member removes. */
	readonly marker: string;
	/** By bundler, string literals of code the member does not use, none of which that bundler's output may hold. */
	readonly absent?: Readonly<Partial<Record<Bundler, ReadonlyArray<string>>>>;
	/** Set when the bundle holds no import at all, although its package declares a dependency. */
	readonly importFree?: true;
	readonly rolldown: number;
	readonly esbuild: number;
}

/** The sizes of one consumer, whether every output held the marker, and the bundlers whose output did not. */
export interface Measurement {
	readonly rolldown: number;
	readonly esbuild: number;
	readonly markerFound: boolean;
	readonly markerMissing: ReadonlyArray<Bundler>;
	/** Each of the budget's `absent` strings a bundle holds, with the bundler whose output holds it. */
	readonly absentFound: ReadonlyArray<{ readonly bundler: Bundler; readonly marker: string }>;
}

/** A consumer that could not be measured. */
export class BudgetError extends Data.TaggedError("BudgetError")<{ readonly message: string }> {}

const Budgets = Schema.Array(
	Schema.Struct({
		package: Schema.String,
		entry: Schema.String,
		member: Schema.String,
		marker: Schema.String,
		absent: Schema.optionalKey(
			Schema.Struct({
				rolldown: Schema.optionalKey(Schema.Array(Schema.String)),
				esbuild: Schema.optionalKey(Schema.Array(Schema.String)),
			}),
		),
		importFree: Schema.optionalKey(Schema.Literal(true)),
		rolldown: Schema.Number,
		esbuild: Schema.Number,
	}),
);

/** The budgets in `value`. Throws on a missing or an unknown key. */
export const parseBudgets = (value: unknown): ReadonlyArray<Budget> =>
	Schema.decodeUnknownSync(Budgets, { onExcessProperty: "error" })(value);

/** The committed budgets. */
export const readBudgets = (): ReadonlyArray<Budget> =>
	parseBudgets(JSON.parse(readFileSync(join(ROOT, BUDGETS_FILE), "utf8")));

const specifierOf = (budget: Budget): string => budget.package + budget.entry.slice(1);

const nameOf = (budget: Budget): string => `${specifierOf(budget)} ${budget.member}`;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** `effect` and its subpaths, which every consumer has and no budget counts. */
const EFFECT = /^effect(?:$|\/)/;

/** The part of rolldown's API this script calls: the root has no `rolldown` to import types from. */
interface Rolldown {
	readonly rolldown: (options: {
		readonly input: string;
		readonly platform: "node";
		readonly external: RegExp;
		readonly resolve: { readonly symlinks: boolean };
		readonly onLog: (level: string, log: { readonly code?: string; readonly message: string }) => void;
	}) => Promise<{
		readonly generate: (options: {
			readonly format: "esm";
			readonly minify: true;
		}) => Promise<{ readonly output: ReadonlyArray<{ readonly type: string; readonly code?: string }> }>;
		readonly close: () => Promise<void>;
	}>;
}

const bundleWithRolldown = async (input: string): Promise<string> => {
	const resolved = createRequire(join(ROOT, "packages/bundler/package.json")).resolve("rolldown");
	const { rolldown } = (await import(pathToFileURL(resolved).href)) as Rolldown;
	const build = await rolldown({
		input,
		platform: "node",
		external: EFFECT,
		// A followed link leaves the consumer's node_modules, and the next kit import then finds the workspace's `src`.
		resolve: { symlinks: false },
		onLog: (level, log) => {
			// An import rolldown cannot resolve becomes external: left out of the size, with a warning at most.
			if (log.code === "UNRESOLVED_IMPORT") throw new Error(log.message);
			if (level === "warn") process.stderr.write(`${log.message}\n`);
		},
	});
	try {
		const { output } = await build.generate({ format: "esm", minify: true });
		return output.map((file) => file.code ?? "").join("");
	} finally {
		await build.close();
	}
};

const bundleWithEsbuild = async (input: string): Promise<string> => {
	const { outputFiles } = await esbuild({
		entryPoints: [input],
		bundle: true,
		format: "esm",
		platform: "node",
		external: ["effect", "effect/*"],
		minify: true,
		// As for rolldown: a kit import resolves in the consumer's node_modules. An unresolved one fails the build.
		preserveSymlinks: true,
		write: false,
		logLevel: "silent",
	});
	return outputFiles.map((file) => file.text).join("");
};

/** How each bundler turns a consumer module into minified code. */
const RUN: Readonly<Record<Bundler, (input: string) => Promise<string>>> = {
	rolldown: bundleWithRolldown,
	esbuild: bundleWithEsbuild,
};

/** The consumer of `budget`: one import, kept alive by a global. */
const consumerOf = (budget: Budget): string => {
	const [imported] = budget.member.split(".");
	return `import { ${imported} } from "${specifierOf(budget)}";\nglobalThis.keep = ${budget.member};\n`;
};

/**
 * The name every scratch consumer directory starts with, under the system
 * temporary directory. The budget test looks for it in a bundle: the bare
 * temporary directory is `/tmp` on Linux, which a bundle may hold as data.
 */
export const CONSUMER_PREFIX = "bundle-budget-";

/** The minified output of the one-member consumer of `budget` under `bundler`, from the builds under `root`. */
export const bundle = (budget: Budget, bundler: Bundler, root: string = ROOT): Effect.Effect<string, BudgetError> =>
	Effect.gen(function* () {
		const fail = (error: unknown): BudgetError =>
			new BudgetError({ message: `${nameOf(budget)} under ${bundler}: ${messageOf(error)}` });
		const packages = yield* Effect.try({
			try: () => kitClosure([budget.package], manifestReader(root)),
			catch: fail,
		});
		const fs = yield* FileSystem.FileSystem;
		const consumer = yield* fs.makeTempDirectoryScoped({ prefix: CONSUMER_PREFIX });
		yield* fs.makeDirectory(join(consumer, "node_modules", "@effected"), { recursive: true });
		for (const name of packages) {
			const built = join(packageDir(name, root), "dist", "prod", "npm", "pkg");
			if (!(yield* fs.exists(join(built, "package.json")))) {
				return yield* fail(`${name} is not built: ${built} has no package.json. Run \`pnpm build --filter ${name}\`.`);
			}
			yield* fs.symlink(built, join(consumer, "node_modules", name));
		}
		const input = join(consumer, "consumer.mjs");
		yield* fs.writeFileString(input, consumerOf(budget));
		return yield* Effect.tryPromise({ try: () => RUN[bundler](input), catch: fail });
	}).pipe(
		Effect.scoped,
		Effect.catchTag("PlatformError", (error) =>
			Effect.fail(new BudgetError({ message: `${nameOf(budget)}: ${error.message}` })),
		),
		Effect.provide(NodeFileSystem.layer),
	);

/** Each string `budget` lists as absent for a bundler that the bundler's output in `code` holds. */
export const absentFoundIn = (budget: Budget, code: Readonly<Record<Bundler, string>>): Measurement["absentFound"] =>
	BUNDLERS.flatMap((bundler) =>
		(budget.absent?.[bundler] ?? [])
			.filter((marker) => code[bundler].includes(marker))
			.map((marker) => ({ bundler, marker })),
	);

/** Bundles the one-member consumer of `budget` with each bundler, from the builds under `root`. */
export const measure = (budget: Budget, root: string = ROOT): Effect.Effect<Measurement, BudgetError> =>
	Effect.gen(function* () {
		const code: Readonly<Record<Bundler, string>> = {
			rolldown: yield* bundle(budget, "rolldown", root),
			esbuild: yield* bundle(budget, "esbuild", root),
		};
		const markerMissing = BUNDLERS.filter((bundler) => !code[bundler].includes(budget.marker));
		return {
			rolldown: Buffer.byteLength(code.rolldown),
			esbuild: Buffer.byteLength(code.esbuild),
			markerFound: markerMissing.length === 0,
			markerMissing,
			absentFound: absentFoundIn(budget, code),
		};
	});

const markerFailure = (budget: Budget, { markerMissing }: Measurement): string =>
	`${nameOf(budget)}: the marker "${budget.marker}" is not in the consumer bundled under ${markerMissing.join(" and ")}, so its size is not the member's.`;

const absentFailures = (budget: Budget, { absentFound }: Measurement): ReadonlyArray<string> =>
	absentFound.map(
		({ bundler, marker }) => `${nameOf(budget)}  ${bundler}  contains "${marker}", which the member does not use`,
	);

/** Why `measured` breaks `budget`, a line per reason; empty when it holds. */
export const budgetFailures = (budget: Budget, measured: Measurement): ReadonlyArray<string> => {
	const failures = measured.markerFound ? [] : [markerFailure(budget, measured)];
	failures.push(...absentFailures(budget, measured));
	for (const bundler of BUNDLERS) {
		if (measured[bundler] <= budget[bundler]) continue;
		failures.push(
			`${nameOf(budget)}: ${measured[bundler]} bytes under ${bundler}, over its budget of ${budget[bundler]}. ` +
				"Find what the consumer now bundles; if the growth is meant, run `pnpm bundle:budgets --write` and state the reason in the commit.",
		);
	}
	return failures;
};

/** The budget for `size`: `current` while its headroom is within the band, or a new one. */
const seed = (current: number, size: number): number => {
	const headroom = current - size;
	if (headroom >= STEP && headroom <= 2 * STEP) return current;
	return Math.ceil((size + STEP) / STEP) * STEP;
};

/**
 * `budgets` with each number outside the headroom band seeded from its size. Throws when a marker is missing, or when
 * a bundle holds an `absent` string.
 */
export const rewriteBudgets = (
	budgets: ReadonlyArray<Budget>,
	measurements: ReadonlyArray<Measurement>,
): ReadonlyArray<Budget> =>
	budgets.map((budget, index) => {
		const measured = measurements[index];
		if (measured === undefined) throw new Error(`${nameOf(budget)}: not measured`);
		if (!measured.markerFound) throw new Error(markerFailure(budget, measured));
		const [unused] = absentFailures(budget, measured);
		if (unused !== undefined) throw new Error(unused);
		return {
			...budget,
			rolldown: seed(budget.rolldown, measured.rolldown),
			esbuild: seed(budget.esbuild, measured.esbuild),
		};
	});

/** The budgets file's format: what the repo's JSON formatter leaves unchanged. */
const WIDTH = 120;
const TAB_WIDTH = 2;

/**
 * The text of the budgets file for `budgets`: tab-indented JSON, with a list of strings on one line while that line
 * fits the formatter's width.
 */
export const formatBudgets = (budgets: ReadonlyArray<Budget>): string => {
	const text = JSON.stringify(budgets, null, "\t").replace(
		/^(\t*)("[^"\n]+": )\[\n((?:\t+"(?:[^"\\\n]|\\.)*",?\n)+)\t*\](,?)$/gm,
		(expanded, indent: string, key: string, items: string, comma: string) => {
			const list = items
				.trim()
				.split("\n")
				.map((item) => item.trim())
				.join(" ");
			const line = `${key}[${list}]${comma}`;
			return indent.length * TAB_WIDTH + line.length <= WIDTH ? `${indent}${line}` : expanded;
		},
	);
	return `${text}\n`;
};

/** Old and new for every entry, and what a raise asks of the commit. */
export const describeWrite = (before: ReadonlyArray<Budget>, after: ReadonlyArray<Budget>): string => {
	let raised = 0;
	const lines = after.flatMap((budget, index) =>
		BUNDLERS.map((bundler) => {
			const to = budget[bundler];
			const from = (before[index] as Budget)[bundler];
			const isRaise = to > from;
			if (isRaise) raised += 1;
			return `${nameOf(budget)}  ${bundler}  ${from} -> ${to}${isRaise ? "  RAISED" : ""}\n`;
		}),
	);
	if (raised > 0) {
		lines.push(
			`${raised} budget(s) RAISED. State in the commit which and why (okf/conventions/state-the-reason-when-a-gate-count-moves.md).\n`,
		);
	}
	return lines.join("");
};

const table = (budgets: ReadonlyArray<Budget>, measurements: ReadonlyArray<Measurement>): string => {
	const rows = [
		["consumer", "bundler", "bytes", "budget"],
		...budgets.flatMap((budget, index) =>
			BUNDLERS.map((bundler) => [
				nameOf(budget),
				bundler,
				String(measurements[index]?.[bundler]),
				String(budget[bundler]),
			]),
		),
	];
	const widths = [0, 1, 2, 3].map((column) => Math.max(...rows.map((row) => row[column]?.length ?? 0)));
	return rows
		.map(
			(row) =>
				`${row
					.map((cell, column) => cell.padEnd(widths[column] ?? 0))
					.join("  ")
					.trimEnd()}\n`,
		)
		.join("");
};

const main = async (): Promise<void> => {
	// A size read from an old build would be written as today's.
	const command = buildCommand("e2e", { projects: [], packedInstall: false, bundleBudgets: true });
	const built = spawnSync("pnpm", ["exec", ...command], { cwd: ROOT, stdio: "inherit" });
	if (built.status !== 0) throw new Error("the budgeted packages did not build");
	const budgets = readBudgets();
	const measurements = await Effect.runPromise(Effect.forEach(budgets, (budget) => measure(budget)));
	if (process.argv.includes("--write")) {
		const rewritten = rewriteBudgets(budgets, measurements);
		writeFileSync(join(ROOT, BUDGETS_FILE), formatBudgets(rewritten));
		process.stdout.write(describeWrite(budgets, rewritten));
		return;
	}
	process.stdout.write(table(budgets, measurements));
	const failures = budgets.flatMap((budget, index) => budgetFailures(budget, measurements[index] as Measurement));
	if (failures.length > 0) throw new Error(failures.join("\n"));
};

if (import.meta.main) {
	main().catch((error: unknown) => {
		process.stderr.write(`${messageOf(error)}\n`);
		process.exitCode = 1;
	});
}
