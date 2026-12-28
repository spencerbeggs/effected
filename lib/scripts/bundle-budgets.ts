/**
 * What a consumer of one member of a kit package pays, held to a budget (`pnpm bundle:budgets`).
 *
 * @remarks
 * Each budget in `lib/configs/bundle-budgets.json` names one member. {@link measure} writes a consumer that imports
 * that member alone from the package's built output, bundles it, and counts the minified bytes with `effect`
 * external. `__test__/bundle-budgets.test.ts` fails when a size passes its budget.
 *
 * The consumer's `node_modules` holds a link to the build of the package and of every kit package it depends on,
 * which is what an install gives it. The workspace's own links resolve to `src`, so a missing build is an error.
 *
 * rolldown is resolved from `packages/bundler`, which declares it; the root does not.
 * Budgets are per bundler, because the two drop unused code and minify by different rules: esbuild keeps an unused
 * class whose member has a computed key (okf/measurements/esbuild-keeps-unused-schema-classes.md). Neither number is
 * always the larger.
 *
 * The 32,827 bytes the rewrite's design gives for `AtomicFile.write` were not reproduced: rolldown gives 34,515
 * here on 2026-12-28. With the kit dependencies left external it is 33,027, so the design's figure likely left them out.
 *
 * With `--write` it rewrites the budgets from the current sizes and prints old and new for each.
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

/** A budget is a measured size rounded up to a multiple of this many bytes. */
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
	readonly rolldown: number;
	readonly esbuild: number;
}

/** The sizes of one consumer, and whether every output held the marker. */
export interface Measurement {
	readonly rolldown: number;
	readonly esbuild: number;
	readonly markerFound: boolean;
}

/** A consumer that could not be measured. */
export class BudgetError extends Data.TaggedError("BudgetError")<{ readonly message: string }> {}

const Budgets = Schema.Array(
	Schema.Struct({
		package: Schema.String,
		entry: Schema.String,
		member: Schema.String,
		marker: Schema.String,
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

const nameOf = (budget: Budget): string => `${budget.package} ${budget.member}`;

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
	const specifier = budget.package + budget.entry.slice(1);
	const [imported] = budget.member.split(".");
	return `import { ${imported} } from "${specifier}";\nglobalThis.keep = ${budget.member};\n`;
};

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
		const consumer = yield* fs.makeTempDirectoryScoped({ prefix: "bundle-budget-" });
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

/** Bundles the one-member consumer of `budget` with each bundler, from the builds under `root`. */
export const measure = (budget: Budget, root: string = ROOT): Effect.Effect<Measurement, BudgetError> =>
	Effect.gen(function* () {
		const rolldown = yield* bundle(budget, "rolldown", root);
		const esbuilt = yield* bundle(budget, "esbuild", root);
		return {
			rolldown: Buffer.byteLength(rolldown),
			esbuild: Buffer.byteLength(esbuilt),
			markerFound: [rolldown, esbuilt].every((code) => code.includes(budget.marker)),
		};
	});

const markerFailure = (budget: Budget): string =>
	`${nameOf(budget)}: the marker "${budget.marker}" is not in the bundled consumer, so its size is not the member's.`;

/** Why `measured` breaks `budget`, a line per reason; empty when it holds. */
export const budgetFailures = (budget: Budget, measured: Measurement): ReadonlyArray<string> => {
	const failures = measured.markerFound ? [] : [markerFailure(budget)];
	for (const bundler of BUNDLERS) {
		if (measured[bundler] <= budget[bundler]) continue;
		failures.push(
			`${nameOf(budget)}: ${measured[bundler]} bytes under ${bundler}, over its budget of ${budget[bundler]}. ` +
				"Find what the consumer now bundles; if the growth is meant, run `pnpm bundle:budgets --write` and state the reason in the commit.",
		);
	}
	return failures;
};

/** `budgets` with each number set to its measured size, rounded up. Throws when a marker is absent. */
export const rewriteBudgets = (
	budgets: ReadonlyArray<Budget>,
	measurements: ReadonlyArray<Measurement>,
): ReadonlyArray<Budget> =>
	budgets.map((budget, index) => {
		const measured = measurements[index];
		if (measured === undefined) throw new Error(`${nameOf(budget)}: not measured`);
		if (!measured.markerFound) throw new Error(markerFailure(budget));
		const roundUp = (size: number): number => Math.ceil(size / STEP) * STEP;
		return { ...budget, rolldown: roundUp(measured.rolldown), esbuild: roundUp(measured.esbuild) };
	});

/** Old and new for every entry, and what a raise asks of the commit. */
export const describeWrite = (before: ReadonlyArray<Budget>, after: ReadonlyArray<Budget>): string => {
	let raised = 0;
	const lines = after.flatMap((budget, index) =>
		BUNDLERS.map((bundler) => {
			const to = budget[bundler];
			const from = before[index]?.[bundler];
			const isRaise = from !== undefined && to > from;
			if (isRaise) raised += 1;
			return `${nameOf(budget)}  ${bundler}  ${from ?? "none"} -> ${to}${isRaise ? "  RAISED" : ""}\n`;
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
		writeFileSync(join(ROOT, BUDGETS_FILE), `${JSON.stringify(rewritten, null, "\t")}\n`);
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
