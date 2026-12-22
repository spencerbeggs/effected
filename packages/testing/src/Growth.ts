import { AssertionError } from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { Script } from "node:vm";

/** How a growth measurement is sized and bounded. */
export interface GrowthOptions {
	/** The small size. The large size is `from * factor`. */
	readonly from: number;
	/** How much larger the large size is. Defaults to 4. `assertOrder` needs an explicit `bound` for any other. */
	readonly factor?: number;
	/** The ratio at or over which the check fails. */
	readonly bound?: number;
	/**
	 * A file to append this measurement to, one JSON line each. Defaults to the file `EFFECTED_GROWTH_REPORT` names,
	 * and to no report when that is unset.
	 */
	readonly report?: string;
	/**
	 * What is being measured, such as the input unit of a check defined in a loop. It is added, in brackets, to every
	 * failure message and report line, so a unit that fails can be named when every unit shares one call site.
	 */
	readonly label?: string;
	/**
	 * The longest the first run at each size may take, in milliseconds of elapsed time, before it is stopped and the
	 * check fails. Defaults to 20 seconds. It is a backstop against a hang, not a bound on the work.
	 */
	readonly runLimitMs?: number;
}

/** What a growth measurement found. */
export interface GrowthResult {
	/** `largeMs / smallMs`. */
	readonly ratio: number;
	/** CPU milliseconds of one run at the small size: the fastest sample. */
	readonly smallMs: number;
	/** CPU milliseconds of one run at the large size: the fastest sample. */
	readonly largeMs: number;
	/** For an assertion message, such as `12.1 ms -> 49.0 ms (4.05x, bound 10)`. */
	readonly detail: string;
}

/** A batch shorter than this is repeated: below it, CPU time is mostly clock resolution. */
const FLOOR_MS = 5;
/** Samples per size, per round. The fastest is kept: noise only ever adds time. */
const SAMPLES = 5;
/** A ratio at or over the bound is measured again for at least this many rounds, so one pause cannot fail fast work. */
const ROUNDS = 3;
/**
 * And until the rounds have spent this much CPU. A run is slow until the compiler has optimized it, and on a Linux
 * runner that took longer than three rounds of a short run: one parse read 3.5 ms as the large size of a check and
 * 0.65 ms as the small size of the next. Work that really grows too fast reads the same ratio however long it is
 * measured, so this costs a failing check two seconds and changes no verdict on it.
 */
const RETRY_BUDGET_MS = 2000;
/**
 * The longest one run may take before it is stopped and fails the check, in milliseconds. Linear work at the sizes
 * used here takes milliseconds, or a few seconds at megabytes. Work that turned quadratic can take minutes, and
 * vitest cannot interrupt a synchronous test at its timeout, so without this it hangs the run.
 */
const RUN_LIMIT_MS = 20_000;
/** A workload still under the floor after this many repetitions is not measurable. */
const MAX_REPETITIONS = 200_000;
/** Once a size has been sampled for this long, it is not sampled again in the round: a slow size is already clear. */
const SAMPLING_BUDGET_MS = 1000;
/** A ratio this many times its bound is not measured again: no retry brings it back under. */
const HOPELESS = 8;
/**
 * A first run this many times slower than every later one did its work once and cached it. A compiler warming up
 * does not make a run of five milliseconds or more fifty times faster; a cache does, and so does one pause, such as a
 * full collection, that lands on that run. So the first run of a fresh `make(size)` is timed too, and only work whose
 * fresh first run is that slow again is cached.
 */
const CACHED = 50;

const unmeasured = (tag: string): string =>
	`Growth: the workload could not be measured${tag}: it stays under 5 ms of CPU after 200,000 repetitions, so its ` +
	"ratio would be clock noise. Give it a larger size.";

/** A label as it is added to a message: ` [label]`, or nothing when there is none. */
const tagOf = (label: string | undefined): string => (label === undefined ? "" : ` [${label}]`);

const cpuNow = (): number => {
	const used = process.cpuUsage();
	return (used.user + used.system) / 1000;
};

/**
 * Where every run's result goes. A call whose result nothing reads is one the optimizer may drop once the loop is
 * hot, and a dropped call times as nothing: the check then reads a ratio of noise, or cannot measure at all. A
 * result stored where the rest of the program could read it has to be computed.
 */
const kept: Array<unknown> = new Array<unknown>(8).fill(undefined);

/** CPU milliseconds of `repetitions` runs. */
const batch = (run: () => unknown, repetitions: number): number => {
	const started = cpuNow();
	for (let index = 0; index < repetitions; index += 1) kept[index & 7] = run();
	const elapsed = cpuNow() - started;
	kept.fill(undefined);
	return elapsed;
};

const RUNAWAY = "__effectedGrowthRun";
const runaway = new Script(`globalThis.${RUNAWAY}()`);

/**
 * Runs `work` once and stops it at `limitMs`. The `vm` watchdog is the one thing that ends a synchronous call from
 * inside its own process. It is used for the first run at each size only: a later run costs what that one did.
 */
const limited = (work: () => void, limitMs: number, size: number, tag: string): void => {
	const scope = globalThis as Record<string, unknown>;
	const outer = scope[RUNAWAY];
	scope[RUNAWAY] = work;
	try {
		runaway.runInThisContext({ timeout: limitMs });
	} catch (error) {
		if ((error as { readonly code?: unknown } | undefined)?.code !== "ERR_SCRIPT_EXECUTION_TIMEOUT") throw error;
		throw new AssertionError({
			message:
				`Growth: one run at size ${size} was stopped after ${limitMs} ms${tag}. The work grows too fast to measure ` +
				"at this size, or the size is far larger than the check needs.",
		});
	} finally {
		scope[RUNAWAY] = outer;
	}
};

/** The repetition count at which one batch of `run` reaches the floor, and what the very first run cost. */
const calibrate = (
	run: () => unknown,
	size: number,
	limitMs: number,
	tag: string,
): { readonly repetitions: number; readonly firstMs: number } => {
	let repetitions = 1;
	let firstMs = Number.NaN;
	for (;;) {
		let elapsed = 0;
		if (Number.isNaN(firstMs)) {
			limited(
				() => {
					elapsed = batch(run, 1);
				},
				limitMs,
				size,
				tag,
			);
			firstMs = elapsed;
		} else {
			elapsed = batch(run, repetitions);
		}
		if (elapsed >= FLOOR_MS) return { repetitions, firstMs };
		if (repetitions >= MAX_REPETITIONS) throw new Error(unmeasured(tag));
		const wanted = elapsed > 0 ? Math.ceil((repetitions * FLOOR_MS * 1.25) / elapsed) : repetitions * 16;
		repetitions = Math.min(MAX_REPETITIONS, Math.max(repetitions * 2, wanted));
	}
};

/** The fastest of up to `SAMPLES` batches, per run: fewer once the sampling budget is spent, and never fewer than one. */
const fastest = (run: () => unknown, repetitions: number): number => {
	let best = Number.POSITIVE_INFINITY;
	let spent = 0;
	for (let sample = 0; sample < SAMPLES && spent < SAMPLING_BUDGET_MS; sample += 1) {
		const elapsed = batch(run, repetitions);
		spent += elapsed;
		best = Math.min(best, elapsed / repetitions);
	}
	return best;
};

const wholeAndPositive = (value: number): boolean => Number.isInteger(value) && value > 0;

/**
 * Where a measurement was asked for: each test-file frame of the stack as `package/__test__/file:line`, the helper
 * that called `Growth` first and the test that called the helper after it.
 */
const callSite = (): string =>
	(new Error().stack ?? "")
		.split("\n")
		.flatMap((frame) => {
			const found = /packages\/([^/]+\/__test__\/[^:)]+:\d+)/.exec(frame);
			return found?.[1] === undefined ? [] : [found[1]];
		})
		.filter((frame, index, frames) => frame !== frames[index - 1])
		.join(" < ");

const measure = (
	make: (size: number) => () => unknown,
	options: GrowthOptions & { readonly bound: number },
): GrowthResult => {
	const factor = options.factor ?? 4;
	const tag = tagOf(options.label);
	if (!wholeAndPositive(options.from)) {
		throw new Error(`Growth: from must be a positive whole number${tag}, got ${options.from}`);
	}
	if (!Number.isInteger(factor) || factor < 2) {
		throw new Error(`Growth: factor must be a whole number of at least 2${tag}, got ${factor}`);
	}
	if (!(options.bound > 1)) throw new Error(`Growth: bound must be over 1${tag}, got ${options.bound}`);
	// One run on an input of its own, thrown away: whatever the first run of this work in the process pays once
	// (modules, tables built on first use, a cold compiler) is paid here, so the first run of each measured input
	// below is slower than its later runs only if that input caches its own answer.
	const limitMs = options.runLimitMs ?? RUN_LIMIT_MS;
	const warm = make(options.from);
	limited(
		() => {
			kept[0] = warm();
		},
		limitMs,
		options.from,
		tag,
	);
	const small = make(options.from);
	const large = make(options.from * factor);
	// Calibration is also the warm-up: each thunk has run to its floor before any sample is kept.
	const smallCalibration = calibrate(small, options.from, limitMs, tag);
	const largeCalibration = calibrate(large, options.from * factor, limitMs, tag);
	const smallRepetitions = smallCalibration.repetitions;
	const largeRepetitions = largeCalibration.repetitions;
	let smallMs = Number.POSITIVE_INFINITY;
	let largeMs = Number.POSITIVE_INFINITY;
	let ratio = Number.NaN;
	let rounds = 0;
	const started = cpuNow();
	while (rounds < ROUNDS || cpuNow() - started < RETRY_BUDGET_MS) {
		rounds += 1;
		smallMs = Math.min(smallMs, fastest(small, smallRepetitions));
		largeMs = Math.min(largeMs, fastest(large, largeRepetitions));
		// Again, now that the large size has run: both sizes usually share their code, which is still warming up
		// while the small size is first timed. Timed only then, the small side reads slow and the ratio low.
		smallMs = Math.min(smallMs, fastest(small, smallRepetitions));
		ratio = largeMs / smallMs;
		if (!Number.isFinite(ratio) || !(smallMs > 0)) throw new Error(unmeasured(tag));
		for (const [firstMs, laterMs, size] of [
			[smallCalibration.firstMs, smallMs, options.from],
			[largeCalibration.firstMs, largeMs, options.from * factor],
		] as const) {
			if (firstMs >= FLOOR_MS && laterMs * CACHED < firstMs && laterMs * CACHED < batch(make(size), 1)) {
				throw new Error(
					`Growth: the work is cached after its first run${tag} (${firstMs.toFixed(3)} ms, then ${laterMs.toFixed(3)} ms), ` +
						"so later runs measure the cache and not the work. Build the work so every run does it.",
				);
			}
		}
		// A larger input at under a quarter of the cost of the smaller is not growth being measured: the two sizes
		// did different things. (Work that costs the same at both sizes reads about one, and noise moves it.)
		if (ratio < 0.25) {
			throw new Error(
				`Growth: the workload could not be measured${tag}: ${factor}x the size cost ${ratio.toFixed(2)}x the time ` +
					`(${smallMs.toFixed(3)} ms -> ${largeMs.toFixed(3)} ms), so the sizes are not doing the same work.`,
			);
		}
		if (ratio < options.bound || ratio >= options.bound * HOPELESS) break;
	}
	// A pass says nothing of its margin, and the margin differs by machine. The report is how a runner says which
	// checks sit near their bounds before one of them fails: lib/scripts/growth-report.ts reads it.
	const report = options.report ?? process.env.EFFECTED_GROWTH_REPORT;
	if (report !== undefined && report !== "") {
		const record = {
			site: callSite(),
			...(options.label === undefined ? {} : { label: options.label }),
			from: options.from,
			factor,
			bound: options.bound,
			ratio,
			smallMs,
			largeMs,
			rounds,
		};
		appendFileSync(report, `${JSON.stringify(record)}\n`);
	}
	return {
		ratio,
		smallMs,
		largeMs,
		detail: `${smallMs.toFixed(3)} ms -> ${largeMs.toFixed(3)} ms at ${factor}x the size (${ratio.toFixed(2)}x, bound ${options.bound})`,
	};
};

/** The bound for an order at factor 4: linear reads about 4 and quadratic about 16, cubic about 64. */
const boundFor = (order: 1 | 2): number => (order === 1 ? 10 : 32);

const assertOrder = (
	make: (size: number) => () => unknown,
	options: GrowthOptions & { readonly order: 1 | 2 },
): GrowthResult => {
	const factor = options.factor ?? 4;
	const tag = tagOf(options.label);
	if (options.bound === undefined && factor !== 4) {
		throw new Error(`Growth: a factor other than 4 needs an explicit bound${tag}, got factor ${factor}`);
	}
	const bound = options.bound ?? boundFor(options.order);
	const result = measure(make, { ...options, factor, bound });
	if (result.ratio >= bound) {
		throw new AssertionError({
			message: `grew faster than order ${options.order}${tag}: ${result.detail}`,
			actual: result.ratio,
			expected: bound,
			operator: "<",
		});
	}
	return result;
};

/**
 * One measurement of how work grows with input size.
 *
 * @remarks
 * A complexity guarantee is checked as a ratio, the time at `from * factor` against the time at `from`, because a
 * ratio holds on any runner where an elapsed-time ceiling does not. Time is CPU time of the process, user plus
 * system, which counts the collector's threads too. Each size is timed as the fastest of five samples, a sample
 * shorter than 5 ms is a batch of repetitions, and a ratio at or over the bound is measured again for at least three
 * rounds and two seconds of CPU, which outlasts a compiler still warming up. The first run at each size is stopped
 * after `runLimitMs` and fails the check, so work that turned quadratic cannot hang the run. A size that takes over a second is sampled once, and a ratio eight times its bound is not measured again,
 * so a regression to exponential work fails in about the time of two runs of it. A test file that reads this is
 * named `.hostile.test.ts`, which runs it one file at a time.
 *
 * The work `make` returns should return what it computed: its result is kept, so the optimizer cannot drop the
 * call. It must do its work on every run: work cached after the first run is refused (a first run fifty times slower
 * than the later ones, again on a fresh `make(size)`, so one pause on a first run is not taken for a cache), as is a
 * larger size that costs under a quarter of the smaller. `make` is called once more than the two sizes measured, for
 * a warm-up run on an input of its own that takes the process's one-time start-up cost, and once more for a size whose
 * first run looked cached. Choose the smallest `from` whose run does real work, tens of thousands of characters for a scan: a short run is
 * repeated until it can be timed, so a larger input adds no accuracy, and it makes a quadratic regression take
 * minutes to report where a small one fails in seconds.
 */
export const Growth: {
	/** CPU milliseconds this process has used: user plus system. */
	readonly cpuNow: () => number;
	/**
	 * Times `make(from)` against `make(from * factor)`. `make` builds the input and returns the work to time, so
	 * building is not timed.
	 *
	 * @throws When a size cannot be measured, or `from`, `factor` or `bound` is not usable.
	 */
	readonly measure: (
		make: (size: number) => () => unknown,
		options: GrowthOptions & { readonly bound: number },
	) => GrowthResult;
	/**
	 * Fails when work grows faster than `order`: at factor 4 the bound is 10 for order 1 and 32 for order 2.
	 *
	 * @throws An `AssertionError` when the ratio is at or over the bound, and an `Error` when it cannot be measured.
	 */
	readonly assertOrder: (
		make: (size: number) => () => unknown,
		options: GrowthOptions & { readonly order: 1 | 2 },
	) => GrowthResult;
} = { cpuNow, measure, assertOrder };
