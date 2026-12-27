// Differential runner: @effected/glob's engine, or another copy of it, against the installed minimatch.
//
//   pnpm --filter @effected/glob differential -- --seed 1 --count 5000
//
// Generates posix and win32 (pattern, path, options) triples from a weighted
// alphabet, runs each in a worker process under a per-triple watchdog (the
// vendored backtracking regexp stalls one process on nested quantified
// extglobs), compares match, hasMagic and throw/typed-failure with the oracle,
// and writes a divergence table. It is not a vitest test: no `.test.ts` name,
// so the default project never collects it. A dispatch runs it in CI, in
// `.github/workflows/full-tests.yml`, with the run id as its seed.
//
// `--engine <src>` runs another copy of the engine, so a port gets its "before"
// numbers without editing `src/`. `--allow-documented` lets a brace-heavy run
// pass: a documented typed refusal is reported but does not fail the run, and a
// watchdog kill is run again with ten times the time, so load or a heavy
// compile passes and an engine that still does not answer fails.

import type { ChildProcess } from "node:child_process";
import { fork } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { EXCEPTION_KINDS } from "../support/oracle.js";
import type { Alphabet } from "./generate.js";
import { DEFAULT_ALPHABET, generate } from "./generate.js";
import type { Outcome, Result, ToParent, ToWorker } from "./worker.js";

const here = dirname(fileURLToPath(import.meta.url));

// pnpm forwards a literal `--` ahead of the flags; drop one leading occurrence
const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values: flags } = parseArgs({
	args: argv,
	options: {
		seed: { type: "string", default: "1" },
		count: { type: "string", default: "2000" },
		platform: { type: "string", default: "both" },
		workers: { type: "string", default: "4" },
		timeout: { type: "string", default: "2000" },
		weights: { type: "string", default: "" },
		alphabet: { type: "string", default: "" },
		"min-tokens": { type: "string", default: "1" },
		"max-tokens": { type: "string", default: "5" },
		out: { type: "string", default: "" },
		"max-rows": { type: "string", default: "60" },
		engine: { type: "string", default: "" },
		"allow-documented": { type: "boolean", default: false },
		help: { type: "boolean", default: false },
	},
	allowPositionals: false,
});

if (flags.help) {
	process.stdout.write(`flags: --seed N --count N --platform posix|win32|both --workers N --timeout MS
       --weights class=N,class=N (0 turns a class off) --alphabet file.json ({class:{tokens,weight}})
       --min-tokens N --max-tokens N --out file.md --max-rows N
       --engine DIR (another copy of the package's src; the default is this one)
       --allow-documented (report documented typed refusals and slow triples without failing)
classes: ${Object.keys(DEFAULT_ALPHABET).join(", ")}\n`);
	process.exit(0);
}

const seed = Number(flags.seed);
const count = Number(flags.count);
const timeoutMs = Number(flags.timeout);
const workerCount = Math.max(1, Number(flags.workers));
const platforms = flags.platform === "both" ? (["posix", "win32"] as const) : ([flags.platform] as ["posix" | "win32"]);
if (
	![seed, count, timeoutMs, workerCount].every(Number.isFinite) ||
	!Number.isInteger(count) ||
	count < 0 ||
	platforms.some((p) => p !== "posix" && p !== "win32")
) {
	process.stderr.write("invalid --seed/--count/--timeout/--workers/--platform\n");
	process.exit(2);
}

let alphabet: Alphabet = flags.alphabet
	? (JSON.parse(readFileSync(resolve(flags.alphabet), "utf8")) as Alphabet)
	: DEFAULT_ALPHABET;
for (const pair of flags.weights ? flags.weights.split(",") : []) {
	const [name, w] = pair.split("=");
	const cls = name === undefined ? undefined : alphabet[name];
	if (!cls || w === undefined || !Number.isFinite(Number(w))) {
		process.stderr.write(`bad --weights entry: ${pair}\n`);
		process.exit(2);
	}
	alphabet = { ...alphabet, [name as string]: { ...cls, weight: Number(w) } };
}

const engineDir = flags.engine ? resolve(flags.engine) : resolve(here, "../../src");
if (!existsSync(resolve(engineDir, "internal/minimatch.ts")) || !existsSync(resolve(engineDir, "internal/limits.ts"))) {
	process.stderr.write(`--engine ${engineDir}: no internal/minimatch.ts and internal/limits.ts there\n`);
	process.exit(2);
}

const cfg = {
	seed,
	alphabet,
	platforms,
	minTokens: Number(flags["min-tokens"]),
	maxTokens: Number(flags["max-tokens"]),
};

// ── the watchdog pool ──────────────────────────────────────────────────────

interface Slot {
	child: ChildProcess;
	current: number | undefined;
	side: "oracle" | "engine";
	timer: NodeJS.Timeout | undefined;
}

const results: Array<Result> = [];
const timeouts: Array<{ index: number; side: string }> = [];
let next = 0;
let finished = 0;

const spawnWorker = (): ChildProcess =>
	fork(resolve(here, "worker.ts"), [engineDir], {
		// the session's own NODE_OPTIONS may carry a tsx import; the worker loads its own
		env: { ...process.env, NODE_OPTIONS: "" },
		execArgv: ["--import", "tsx", "--stack-size=1800"],
	});

const done = new Promise<void>((resolveAll) => {
	const dispatch = (slot: Slot): void => {
		if (next >= count) {
			slot.child.kill();
			if (finished >= count) resolveAll();
			return;
		}
		const index = next++;
		slot.current = index;
		slot.side = "oracle";
		const msg: ToWorker = { index, triple: generate(cfg, index) };
		slot.timer = setTimeout(() => {
			// the watchdog: a stalled worker cannot be asked to stop, only killed
			timeouts.push({ index, side: slot.side });
			finished++;
			slot.child.removeAllListeners();
			slot.child.kill("SIGKILL");
			slot.child = attach(slot);
			dispatch(slot);
		}, timeoutMs);
		slot.child.send(msg);
	};
	const attach = (slot: Slot): ChildProcess => {
		const child = spawnWorker();
		child.on("message", (m: ToParent) => {
			if (m.t === "phase") {
				slot.side = m.side;
				return;
			}
			clearTimeout(slot.timer);
			results.push(m.result);
			finished++;
			dispatch(slot);
		});
		child.on("exit", (code, sig) => {
			if (slot.current !== undefined && slot.timer && sig !== "SIGKILL" && code !== 0 && code !== null) {
				// a crash is a result too: record it and move on
				clearTimeout(slot.timer);
				timeouts.push({ index: slot.current, side: `crash(${code})` });
				finished++;
				slot.child = attach(slot);
				dispatch(slot);
			}
		});
		return child;
	};
	for (let i = 0; i < Math.min(workerCount, count); i++) {
		const slot: Slot = {
			child: undefined as unknown as ChildProcess,
			current: undefined,
			side: "oracle",
			timer: undefined,
		};
		slot.child = attach(slot);
		dispatch(slot);
	}
	if (count === 0) resolveAll();
});

/** One triple in a fresh worker of its own: its result, or the side that did not answer in time. */
const runAgain = (index: number, ms: number): Promise<Result | { readonly side: string }> =>
	new Promise((settle) => {
		const child = spawnWorker();
		let side = "oracle";
		const end = (answer: Result | { readonly side: string }): void => {
			clearTimeout(timer);
			child.removeAllListeners();
			child.kill("SIGKILL");
			settle(answer);
		};
		const timer = setTimeout(() => end({ side }), ms);
		child.on("message", (m: ToParent) => {
			if (m.t === "phase") side = m.side;
			else end(m.result);
		});
		child.on("exit", (code) => end({ side: `crash(${code})` }));
		child.send({ index, triple: generate(cfg, index) } satisfies ToWorker);
	});

const started = Date.now();
await done;
/** Killed once, then answered with more time: slow, not stuck. The answer is classified like any other. */
let slow = 0;
/** The oracle never answered, so there is nothing to hold the engine to. */
let oracleStalled = 0;
if (flags["allow-documented"]) {
	const killed = timeouts.splice(0);
	const retry = async (): Promise<void> => {
		for (let kill = killed.shift(); kill !== undefined; kill = killed.shift()) {
			const again = await runAgain(kill.index, timeoutMs * 10);
			if ("index" in again) {
				slow++;
				results.push(again);
			} else if (again.side === "oracle") oracleStalled++;
			else timeouts.push({ index: kill.index, side: again.side });
		}
	};
	await Promise.all(Array.from({ length: workerCount }, retry));
}
const elapsed = Date.now() - started;

// ── classification ─────────────────────────────────────────────────────────

const show = (o: Outcome): string =>
	o.kind === "ok"
		? `match=${o.match} magic=${o.hasMagic}`
		: o.kind === "typed"
			? `typed:${o.reason}`
			: `throw:${o.message.slice(0, 60)}`;

interface Row {
	readonly kind: string;
	readonly index: number;
	readonly pattern: string;
	readonly path: string;
	readonly options: string;
	readonly oracle: string;
	readonly engine: string;
	readonly exceptions: string;
}

/**
 * The refusals the package documents as divergences: the engine fails typed at
 * compile where 11 goes on. `InvalidRegExp` is not one of them.
 */
const DOCUMENTED_REFUSALS: ReadonlySet<string> = new Set([
	"ExpansionBudgetExceeded",
	"CompileBudgetExceeded",
	"NestingDepthExceeded",
]);
const documented = new Map<string, number>();

const classify = (r: Result): string | undefined => {
	const { oracle: o, engine: e } = r;
	if (o.kind === "throw" && e.kind === "ok") return "oracle-throws-engine-accepts";
	if (e.kind === "throw") return "engine-defect";
	if (e.kind === "typed" && o.kind === "ok")
		return e.reason === "InvalidRegExp" ? "InvalidRegExp-on-accepted" : "typed-failure-on-accepted";
	if (o.kind === "ok" && e.kind === "ok") {
		if (o.match !== e.match) return "match";
		if (o.hasMagic !== e.hasMagic) return "hasMagic";
	}
	return undefined;
};

const rows: Array<Row> = [];
const excepted = new Map<string, number>();
let agreed = 0;
for (const r of results.sort((a, b) => a.index - b.index)) {
	const kind = classify(r);
	if (kind === undefined) {
		agreed++;
		continue;
	}
	const t = generate(cfg, r.index);
	// InvalidRegExp-on-accepted is its own report (#1279), never an exception
	// each named exception excuses only the divergence kinds it documents; any other kind is reported
	const excusing = r.exceptions.filter((name) => EXCEPTION_KINDS[name]?.includes(kind));
	if (excusing.length > 0) {
		for (const name of excusing) excepted.set(`${name} / ${kind}`, (excepted.get(`${name} / ${kind}`) ?? 0) + 1);
		continue;
	}
	if (
		flags["allow-documented"] &&
		kind === "typed-failure-on-accepted" &&
		r.engine.kind === "typed" &&
		DOCUMENTED_REFUSALS.has(r.engine.reason)
	) {
		documented.set(r.engine.reason, (documented.get(r.engine.reason) ?? 0) + 1);
		continue;
	}
	rows.push({
		kind,
		index: r.index,
		pattern: t.pattern,
		path: t.path,
		options: JSON.stringify(t.options),
		oracle: show(r.oracle),
		engine: show(r.engine),
		exceptions: r.exceptions.join(","),
	});
}

const cell = (s: string): string => {
	const short = s.length > 120 ? `${s.slice(0, 120)}… (${s.length} chars)` : s;
	// Each cell is a JSON string literal, because no spelling of a literal `\|` survives a GFM table cell. A code span
	// never unescapes `\\`, and the cell scanner (cmark-gfm `table_cell`) reads `\\` as one escaped character, so an odd
	// backslash run before an escaped pipe opens a live separator. JSON escapes every backslash, so a run before a pipe
	// is always even, and the reader decodes the cell exactly. A backtick becomes its JSON escape, so the span can't close.
	const json = JSON.stringify(short).replace(/`/g, "\\u0060");
	return `\`${json.replace(/\|/g, "\\|")}\``;
};
const byKind = new Map<string, Array<Row>>();
for (const row of rows) byKind.set(row.kind, [...(byKind.get(row.kind) ?? []), row]);
const maxRows = Number(flags["max-rows"]);

const out: Array<string> = [
	"# glob differential run",
	"",
	`seed ${seed}, ${count} triples (${platforms.join("+")}), ${workerCount} workers, ${timeoutMs} ms watchdog, ${elapsed} ms`,
	"",
	"Each table cell is a JSON string literal: decode it with `JSON.parse` to get the exact pattern, path or value.",
	`rerun: pnpm --filter @effected/glob differential -- --seed ${seed} --count ${count} --platform ${flags.platform}${flags.weights ? ` --weights ${flags.weights}` : ""}${flags.alphabet ? ` --alphabet ${flags.alphabet}` : ""} --min-tokens ${flags["min-tokens"]} --max-tokens ${flags["max-tokens"]}${flags.engine ? ` --engine ${flags.engine}` : ""}${flags["allow-documented"] ? " --allow-documented" : ""}`,
	"",
	"## Summary",
	"",
	"| bucket | count |",
	"| --- | --- |",
	`| agreed | ${agreed} |`,
	`| excepted (named) | ${[...excepted.values()].reduce((n, c) => n + c, 0)} |`,
	`| watchdog kills / crashes | ${timeouts.length} |`,
	...(slow > 0 ? [`| slow, answered with more time (allowed) | ${slow} |`] : []),
	...(oracleStalled > 0 ? [`| the oracle never answered (allowed) | ${oracleStalled} |`] : []),
	...[...documented].map(([reason, n]) => `| typed refusal: ${reason} (allowed) | ${n} |`),
	...[...byKind].map(([k, v]) => `| ${k} | ${v.length} |`),
	"",
];
if (excepted.size > 0) {
	out.push("## Excepted", "", "| exception / divergence | count |", "| --- | --- |");
	for (const [k, n] of excepted) out.push(`| ${k} | ${n} |`);
	out.push("");
}
if (timeouts.length > 0) {
	out.push("## Watchdog kills", "", "| index | side | pattern | path | options |", "| --- | --- | --- | --- | --- |");
	for (const t of timeouts.sort((a, b) => a.index - b.index).slice(0, maxRows)) {
		const tr = generate(cfg, t.index);
		out.push(
			`| ${t.index} | ${t.side} | ${cell(tr.pattern)} | ${cell(tr.path)} | ${cell(JSON.stringify(tr.options))} |`,
		);
	}
	out.push("");
}
for (const [kind, list] of byKind) {
	out.push(
		`## ${kind} (${list.length})`,
		"",
		"| index | pattern | path | options | oracle | engine |",
		"| --- | --- | --- | --- | --- | --- |",
	);
	for (const row of list.slice(0, maxRows)) {
		out.push(
			`| ${row.index} | ${cell(row.pattern)} | ${cell(row.path)} | ${cell(row.options)} | ${cell(row.oracle)} | ${cell(row.engine)} |`,
		);
	}
	if (list.length > maxRows) out.push("", `... ${list.length - maxRows} more`);
	out.push("");
}

const outFile = resolve(flags.out || resolve(here, "../../.cache/differential", `seed-${seed}.md`));
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${out.join("\n")}\n`);

process.stdout.write(`${out.slice(0, 20 + excepted.size + documented.size).join("\n")}\n\ntable: ${outFile}\n`);
process.exit(rows.length > 0 || timeouts.length > 0 ? 1 : 0);
