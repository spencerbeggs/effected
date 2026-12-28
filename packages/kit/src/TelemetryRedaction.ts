import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Tracer from "effect/Tracer";

/**
 * One error of a failure, as an OTLP exporter would ship it: the input of a {@link TelemetryRedactor}.
 *
 * @public
 */
export interface TelemetryFailure {
	/** The error's name, exported as `exception.type`: a tagged error's tag, or `Error`. */
	readonly name: string;
	/** The error's message, exported as `exception.message`, and as the span's `status.message` for the first error. */
	readonly message: string;
	/** The error's stack trace with its `cause` chain, exported as `exception.stacktrace`. */
	readonly stack: string;
	/** The value the effect failed or died with, for a redactor that decides by its type. */
	readonly original: unknown;
}

/**
 * What a {@link TelemetryRedactor} answers for one {@link TelemetryFailure}: the text exported in its place.
 *
 * @public
 */
export interface TelemetryFailureReplacement {
	/** The name to export. Omitted, the error's own name is kept. */
	readonly name?: string;
	/** The message to export, in full. */
	readonly message: string;
	/**
	 * The stack trace to export. Omitted, the stack is the one line `<name>: <message>`, with no frames and no `cause`
	 * chain.
	 */
	readonly stack?: string;
}

/**
 * Rewrites one error of a failure before an exporter reads it. It runs once per error, synchronously, as the span
 * ends or the cause is logged. A redactor that throws exports the error's name alone, as
 * {@link TelemetryRedaction.nameOnly} would.
 *
 * @public
 */
export type TelemetryRedactor = (failure: TelemetryFailure) => TelemetryFailureReplacement;

/**
 * Options for {@link TelemetryRedaction.layer}.
 *
 * @public
 */
export interface TelemetryRedactionOptions {
	/** Rewrites each error of a failure. Defaults to {@link TelemetryRedaction.nameOnly}. */
	readonly failure?: TelemetryRedactor;
}

const nameOnly: TelemetryRedactor = (failure) => ({ message: failure.name });

/** Keeps an error's own text, so only the live error is lost: what every carrier applies when nothing else does. */
const textOnly: TelemetryRedactor = (failure) => ({ message: failure.message, stack: failure.stack });

/**
 * Set on a tracer that already redacts, so a carrier leaves it alone: an application's redactor must be handed the
 * program's own error, never a stand-in for it. A registered symbol, since `@effected/github-actions` reads it with no
 * edge to this package, and an install can hold two copies of this one.
 */
const REDACTS = Symbol.for("@effected/kit/TelemetryRedaction/redacts");

/** The redactor of the `TelemetryRedaction.layer` in force, `undefined` outside one. */
const CurrentRedactor = Context.Reference<TelemetryRedactor | undefined>(
	"@effected/kit/TelemetryRedaction/CurrentRedactor",
	{
		defaultValue: () => undefined,
	},
);

/**
 * What the loggers `TelemetryRedaction.layer` wrapped log in place of a line's own message: `undefined` for the line's
 * own, `Option.some(message)` for `message`, `Option.none()` for nothing at all.
 */
const ExportedMessage = Context.Reference<Option.Option<unknown> | undefined>(
	"@effected/kit/TelemetryRedaction/ExportedMessage",
	{ defaultValue: () => undefined },
);

/** `Cause.prettyErrors` as an exporter calls it, or nothing when reading one of the errors throws. */
const prettyErrors = (cause: Cause.Cause<unknown>): ReadonlyArray<Error> => {
	try {
		return Cause.prettyErrors(cause, { includeCauseInStack: true });
	} catch {
		return [];
	}
};

/** The tag of an error's `reason`, which core's exporters send as `effect.error.reason`. */
const reasonTag = (error: Error | undefined): string | undefined => {
	try {
		const tag = (error as { readonly reason?: { readonly _tag?: unknown } } | undefined)?.reason?._tag;
		return typeof tag === "string" ? tag : undefined;
	} catch {
		return undefined;
	}
};

/**
 * The cause an exporter reads in place of `cause`: every `Fail` and `Die` reason replaced by a plain object holding
 * only the redacted name, message and stack and the tag of the error's `reason`, and every interrupt kept. A cause with
 * no `Fail` or `Die` reason is returned as it is.
 */
const redactCause = (cause: Cause.Cause<unknown>, redact: TelemetryRedactor): Cause.Cause<unknown> => {
	if (!cause.reasons.some((reason) => !Cause.isInterruptReason(reason))) return cause;
	// The same call core's OTLP tracer and logger make, so the redactor sees exactly what would be exported. Each
	// error is one `Fail` or `Die` reason, in order: interrupts are skipped while any other reason is present.
	const errors = prettyErrors(cause);
	let next = 0;
	return Cause.fromReasons(
		cause.reasons.map((reason) => {
			if (Cause.isInterruptReason(reason)) return reason;
			const pretty = errors[next++];
			const original = Cause.isFailReason(reason) ? reason.error : reason.defect;
			const name = pretty?.name ?? "Error";
			const failure: TelemetryFailure = {
				name,
				message: pretty?.message ?? "",
				stack: pretty?.stack ?? `${name}: `,
				original,
			};
			let replacement: TelemetryFailureReplacement;
			try {
				replacement = redact(failure);
			} catch {
				replacement = nameOnly(failure);
			}
			const out = replacement.name ?? name;
			const header = `${out}: ${replacement.message}`;
			const tag = reasonTag(pretty);
			// A plain object with no `cause` and no annotations: core renders an object's own `name`, `message` and
			// `stack`, and would append a reason's annotated stack frame or an `Error`'s cause chain.
			const value = {
				name: out,
				message: replacement.message,
				// Core drops a stack's first line unless it is the `<name>: <message>` header, on one line or as written.
				...(replacement.stack === undefined
					? {}
					: {
							stack:
								replacement.stack.startsWith(header) || replacement.stack.startsWith(header.replace(/[\r\n]+/g, " "))
									? replacement.stack
									: `${header}\n${replacement.stack}`,
						}),
				...(tag === undefined ? {} : { reason: { _tag: tag } }),
			};
			return Cause.isFailReason(reason) ? Cause.makeFailReason(value) : Cause.makeDieReason(value);
		}),
	);
};

/** A success without its value. A failure with no `Fail` or `Die` reason (an interrupt only) is returned as it is. */
const redactExit = (exit: Exit.Exit<unknown, unknown>, redact: TelemetryRedactor): Exit.Exit<unknown, unknown> => {
	if (Exit.isSuccess(exit)) return Exit.void;
	const cause = redactCause(exit.cause, redact);
	return cause === exit.cause ? exit : Exit.failCause(cause);
};

/** The span-event attribute core's `tracerLogger` prints a logged cause into. */
const EVENT_CAUSE = "effect.cause";

/**
 * Set while a logger this module wrapped writes, so the tracer knows an event's printed cause was redacted before it
 * was printed. A logger's write, and the `span.event` call it makes, run synchronously.
 */
let redactedWrites = 0;

/**
 * A printed cause as the redactor sees a failure: its first line's leading name, else `Error`, with the whole text as
 * message and stack. Only a logger this module did not wrap reaches this, such as an ambient `tracerLogger` beneath a
 * layer that adds no logger.
 */
const redactPrinted = (printed: string, redact: TelemetryRedactor): string => {
	const name = /^([A-Za-z_$][\w$]*)(?::|$)/u.exec(printed)?.[1] ?? "Error";
	const failure: TelemetryFailure = { name, message: printed, stack: printed, original: printed };
	let replacement: TelemetryFailureReplacement;
	try {
		replacement = redact(failure);
	} catch {
		replacement = nameOnly(failure);
	}
	const header = `${replacement.name ?? name}: ${replacement.message}`;
	return replacement.stack === undefined || replacement.stack.startsWith(header)
		? (replacement.stack ?? header)
		: `${header}\n${replacement.stack}`;
};

/** A tracer over `inner` whose spans are `inner`'s own objects, each passed through `change` as it starts. */
const mapSpans = (inner: Tracer.Tracer, change: (span: Tracer.Span) => void): Tracer.Tracer =>
	Tracer.make({
		span(options) {
			const span = inner.span(options);
			change(span);
			return span;
		},
		...(inner.context === undefined
			? {}
			: // Called as a member of `inner`, so a hook that reads `this` still sees its own tracer.
				{ context: (primitive, fiber) => (inner.context as NonNullable<Tracer.Tracer["context"]>)(primitive, fiber) }),
	});

/**
 * Rewrites the exit `span` ends with, and nothing else. Only `end` is replaced, on the inner span itself. The span the
 * program holds stays the inner tracer's own object: it is the parent its children record, the tracer exports it
 * through `this`, and its lazy ids, attributes, events and sampling are the inner tracer's. A wrapper object would be a
 * second identity for every one of those. `end` runs after the effect's exit is decided, so the rewrite changes only
 * what the tracer reads from the exit.
 */
const mapEnd = (
	span: Tracer.Span,
	change: (exit: Exit.Exit<unknown, unknown>) => Exit.Exit<unknown, unknown>,
): void => {
	const end = span.end;
	span.end = (endTime, exit) => end.call(span, endTime, change(exit));
};

const redactTracer = (inner: Tracer.Tracer, redact: TelemetryRedactor): Tracer.Tracer => {
	const tracer = mapSpans(inner, (span) => {
		// A cause logged inside the span reaches it as an event that core's `tracerLogger` prints the cause into. A
		// `tracerLogger` this module wrapped printed the redacted cause; any other one printed it in full, so the value is
		// redacted here. Only that one attribute is rewritten, and only when present.
		const event = span.event;
		span.event = (name, startTime, attributes) =>
			event.call(
				span,
				name,
				startTime,
				redactedWrites > 0 || attributes === undefined || typeof attributes[EVENT_CAUSE] !== "string"
					? attributes
					: { ...attributes, [EVENT_CAUSE]: redactPrinted(attributes[EVENT_CAUSE], redact) },
			);
		mapEnd(span, (exit) => redactExit(exit, redact));
	});
	return Object.assign(tracer, { [REDACTS]: true });
};

/** The spans of `inner` with no live value in the exit they end with: what every carrier installs. */
const withoutValuesTracer = (inner: Tracer.Tracer): Tracer.Tracer =>
	REDACTS in inner ? inner : mapSpans(inner, (span) => mapEnd(span, (exit) => redactExit(exit, textOnly)));

const redactLogger = (
	inner: Logger.Logger<unknown, unknown>,
	redact: TelemetryRedactor,
): Logger.Logger<unknown, unknown> =>
	Logger.make((options) => {
		const exported = options.fiber.getRef(ExportedMessage);
		if (exported !== undefined && Option.isNone(exported)) return;
		redactedWrites += 1;
		try {
			return inner.log({
				...options,
				...(exported === undefined ? {} : { message: exported.value }),
				cause: redactCause(options.cause, redact),
			});
		} finally {
			redactedWrites -= 1;
		}
	});

/**
 * Redacts what an application's telemetry layer is given: the message and stack trace of a failed span and of a
 * logged cause, and the value a successful span produced.
 *
 * @remarks
 * Core's OTLP tracer exports a failed span's first error message as its `status.message`, and one `exception` event
 * per error with `exception.type`, `exception.message` and `exception.stacktrace`. Core's OTLP logger exports the same
 * three attributes for a log line that carries a cause. An error message often names an absolute path, such as a
 * config file or a repository root, and a stack trace names the install location.
 *
 * {@link TelemetryRedaction.layer} takes the telemetry layer an application hands its carrier and returns one that
 * provides the same services, with the tracer and the loggers it installs rewriting each error through a
 * {@link TelemetryRedactor} before they read it. The result goes wherever the layer went: `CliRuntime.main`'s
 * `telemetry` option in `@effected/cli-kit`, `McpTelemetry.make` in `@effected/mcp-kit`, or
 * {@link ProcessTelemetry.make}.
 *
 * - A successful span ends as a success with no value: a tracer that reads results never sees what the operation
 *   produced.
 * - The tag of a failed error's `reason` is kept, which core's exporters send as `effect.error.reason`.
 * - A carrier hands any other tracer the error's text in place of the error, and no value, through
 *   {@link TelemetryRedaction.withoutValues}. It leaves a tracer wrapped here alone, so your redactor always reads the
 *   program's own error.
 * - A span that was only interrupted passes through untouched.
 * - Nothing else changes. The program's own exit, span names, parents, attributes, events, links, timing and
 *   sampling are the inner tracer's.
 * - The loggers rewritten are the ones the layer adds, and core's `Logger.tracerLogger` in the layer's own set. A
 *   layer that adds no logger provides none, so the loggers where it is used stay in force. The carrier's own logger
 *   keeps the full cause.
 * - Core's `tracerLogger` writes a line logged inside a span onto that span as an event, with the cause printed into
 *   its `effect.cause` attribute. The tracer rewrites that one attribute through the redactor when no wrapped logger
 *   wrote it, reading the printed cause's first word as the error's name. A logger of your own that writes the cause
 *   under another attribute is not recognised: redact it yourself.
 * - A log line's own message is not rewritten, nor an attribute or an event the program records itself. A carrier
 *   that logs a report built from a failure says what the layer's loggers get instead, through
 *   {@link TelemetryRedaction.current} and {@link TelemetryRedaction.exportAs}: `CliRuntime.main` in
 *   `@effected/cli-kit` hands them its failure report rebuilt from the redacted cause, as one line, while the CLI's own
 *   output keeps the full report.
 *
 * @example
 * ```ts
 * import { CliRuntime } from "@effected/cli-kit"
 * import { TelemetryRedaction } from "@effected/kit"
 * import type { Effect, Layer } from "effect"
 *
 * declare const program: Effect.Effect<void>
 * declare const platform: Layer.Layer<never>
 * // The application's exporter: core's `Otlp.layerFromConfig` over an `HttpClient`, say.
 * declare const exporter: Layer.Layer<never>
 *
 * CliRuntime.main(program, { platform, telemetry: TelemetryRedaction.layer(exporter) })
 * ```
 *
 * @public
 */
export class TelemetryRedaction {
	private constructor() {}

	/**
	 * Exports an error's name alone: the message is the name, such as `GitCommandError`, and the stack is the one
	 * line `GitCommandError: GitCommandError`. The default of {@link TelemetryRedaction.layer}.
	 */
	static readonly nameOnly: TelemetryRedactor = nameOnly;

	/**
	 * The redactor of the {@link TelemetryRedaction.layer} in force, and `Option.none()` outside one: for a carrier
	 * that renders a failure into a log line's message, so it can render the redacted cause for the exporting
	 * loggers.
	 */
	static readonly current: Effect.Effect<Option.Option<TelemetryRedactor>> = Effect.map(
		Effect.service(CurrentRedactor),
		(redact) => Option.fromUndefinedOr(redact),
	);

	/**
	 * `cause` as the layer's tracer and loggers export it: every `Fail` and `Die` reason replaced by the error `redact`
	 * answers, with no stack frame or `cause` chain beyond what it returns, and every interrupt kept. A cause with no
	 * `Fail` or `Die` reason is returned as it is.
	 */
	static readonly cause = (cause: Cause.Cause<unknown>, redact: TelemetryRedactor): Cause.Cause<unknown> =>
		redactCause(cause, redact);

	/**
	 * Within `self`, every log line the layer's loggers receive carries `message` in place of its own, or reaches them
	 * not at all for `Option.none()`. The loggers already installed where the layer was built see each line as it was
	 * logged. Outside a {@link TelemetryRedaction.layer} it changes nothing.
	 */
	static readonly exportAs =
		(message: Option.Option<unknown>) =>
		<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
			Effect.provideService(self, ExportedMessage, message);

	/**
	 * A tracer that hands every span's end to `inner` with its failure rewritten by `redact`, and a success without the
	 * value it produced. For an application that holds a tracer rather than a layer; {@link TelemetryRedaction.layer} is
	 * built on it.
	 */
	static readonly tracer = (inner: Tracer.Tracer, redact: TelemetryRedactor = nameOnly): Tracer.Tracer =>
		redactTracer(inner, redact);

	/**
	 * The telemetry layer `telemetry` with its tracer handed no live value in the exit a span ends with. A success holds
	 * nothing, and a failure holds each error's name, message, stack trace and `reason` tag in place of the error itself.
	 * A layer that provides no tracer is returned unchanged in effect.
	 *
	 * @remarks
	 * A span ends with its effect's exit, so a tracer that records exits would keep a file's text, a response body, or
	 * the live request of core's HTTP client span, whose `authorization` header is the credential, on a success and a
	 * failure alike. It covers every span the tracer is given: the kit's, core's and the application's own. Status,
	 * timing, attributes, events and links are unchanged, an exit that is only an interruption passes through as it is,
	 * and core's OTLP exporter sends what it sent before.
	 *
	 * The carriers apply it to the layer they are handed (`CliRuntime.main` in `@effected/cli-kit`, `McpTelemetry.make`
	 * in `@effected/mcp-kit` and {@link ProcessTelemetry.make}), so an application on one has nothing to do. Apply it
	 * where you install a tracer without a carrier. A tracer {@link TelemetryRedaction.layer} or
	 * {@link TelemetryRedaction.tracer} already wrapped is left alone.
	 *
	 * An error's message and stack trace still name what they name, a path among them. {@link TelemetryRedaction.layer}
	 * redacts those too.
	 */
	static readonly withoutValues = <ROut, E, RIn>(telemetry: Layer.Layer<ROut, E, RIn>): Layer.Layer<ROut, E, RIn> =>
		Layer.flatMap(telemetry, (context) =>
			Layer.succeedContext(
				context.mapUnsafe.has(Tracer.Tracer.key)
					? Context.add(context, Tracer.Tracer, withoutValuesTracer(Context.get(context, Tracer.Tracer)))
					: context,
			),
		);

	/**
	 * The telemetry layer `telemetry` with its tracer, and every logger it adds, rewriting each error of a failure
	 * through `options.failure`, {@link TelemetryRedaction.nameOnly} by default, and each success without its value, as
	 * {@link TelemetryRedaction.withoutValues} does. A layer that provides no tracer and adds no logger is returned
	 * unchanged in effect.
	 */
	static readonly layer = <ROut, E, RIn>(
		telemetry: Layer.Layer<ROut, E, RIn>,
		options?: TelemetryRedactionOptions,
	): Layer.Layer<ROut, E, RIn> => {
		const redact = options?.failure ?? nameOnly;
		return Layer.unwrap(
			Effect.gen(function* () {
				// The loggers already installed where the layer is built. Any other logger in its output, it added.
				const before = yield* Logger.CurrentLoggers;
				return Layer.flatMap(telemetry, (context) => {
					let next = Context.add(context, CurrentRedactor, redact);
					if (context.mapUnsafe.has(Tracer.Tracer.key)) {
						next = Context.add(next, Tracer.Tracer, redactTracer(Context.get(context, Tracer.Tracer), redact));
					}
					// Core's `tracerLogger` writes each line logged inside a span onto it as an event carrying the cause
					// printed in full (`effect.cause`). In the layer's own set it is swapped for a copy that redacts the
					// cause before printing it, so the event keeps what the redactor keeps. A layer that adds no logger
					// provides none: the loggers where it is used stay in force, and the tracer redacts the printed cause
					// of any event their `tracerLogger` writes.
					if (context.mapUnsafe.has(Logger.CurrentLoggers.key)) {
						const loggers = new Set<Logger.Logger<unknown, unknown>>();
						for (const logger of Context.get(context, Logger.CurrentLoggers)) {
							loggers.add(logger !== Logger.tracerLogger && before.has(logger) ? logger : redactLogger(logger, redact));
						}
						next = Context.add(next, Logger.CurrentLoggers, loggers);
					}
					return Layer.succeedContext(next);
				});
			}),
		);
	};
}
