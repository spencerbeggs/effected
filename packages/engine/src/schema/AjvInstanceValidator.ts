import * as InstanceValidator from "@effected/schemastore/InstanceValidator";
import type { ErrorObject } from "ajv";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { makeInstanceAjv } from "./internal/ajv.js";

// `InstanceValidator.Finding` carries the same structure `SchemaValidator.Finding`
// does, but its pointer addresses the INSTANCE — keep the mapping its own function so
// the two report types never cross.
/** ajv points an undeclared key's error at the object that holds it, so the message has to name the key. */
const messageOf = (error: ErrorObject): string => {
	const message = error.message ?? "instance is not valid";
	const key: unknown = error.params.additionalProperty ?? error.params.unevaluatedProperty;
	return typeof key === "string" ? `${message}: ${JSON.stringify(key)}` : message;
};

const findingFromAjvError = (error: ErrorObject): InstanceValidator.Finding =>
	InstanceValidator.Finding.make({
		// ajv's `instancePath` is already a JSON pointer into the value it
		// validated — here, the payload instance itself.
		path: error.instancePath,
		message: messageOf(error),
		keyword: error.keyword,
	});

/**
 * The shipped `InstanceValidator` implementation: the same ajv strict-mode
 * setup `AjvValidator` gates documents with — the declared `KeywordFamilies`
 * keywords and the standard `ajv-formats` vocabulary registered, through one
 * shared setup — pointed at a payload instance instead of the
 * meta-schema.
 *
 * @remarks
 * Lives in the tool, not the library, for the same reason `AjvValidator`
 * does: `@effected/schemastore` owns the `InstanceValidator` contract and
 * its doubles, an application that imports it at runtime never pulls an
 * engine, and `effected schema validate` composes this layer at its edge. It is
 * exported for a program that validates payloads itself and wants the same
 * verdict the command gives — a document the `check` gate admits always compiles
 * here, so the two engines cannot drift.
 *
 * `validate` compiles the document and runs the instance against it. An
 * instance the document rejects answers `InstanceValidator.Finding` values — ajv's
 * structured `instancePath` pointer and `keyword` preserved, `allErrors`
 * on, so one run reports every problem, not just the first. A finding for a
 * key the document does not allow points at the object that holds the key and
 * names the key in its message. A document the
 * engine cannot compile (a meta-schema failure, a strict-mode rejection, a
 * `$schema` naming a draft other than Draft-07 or 2020-12, a
 * declared keyword whose NAME ajv's grammar refuses) fails
 * `InstanceValidatorError`: unlike `AjvValidator`, whose subject IS the
 * document, this contract's subject is the instance, and a document that
 * yields no verdict is the engine failing to run as a mechanism. The
 * document's own gate is `SchemaValidator`'s job — `effected schema check` runs
 * it before a document is ever published.
 *
 * The document's `$schema` picks the draft: Draft-07, also used when it names
 * none, or 2020-12, which `Schema.toJsonSchemaDocument` in `effect` describes.
 *
 * `strict` defaults to `true` — SchemaStore's gate. Each call builds its own
 * ajv instance, so documents sharing an `$id` never collide.
 *
 * @example
 * ```ts
 * import { InstanceValidator } from "@effected/schemastore";
 * import { AjvInstanceValidator } from "@effected/engine/schema";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const validator = yield* InstanceValidator.InstanceValidator;
 *   return yield* validator.validate({ type: "object" }, { any: "payload" });
 * });
 *
 * Effect.runPromise(Effect.provide(program, AjvInstanceValidator.layer));
 * // => []
 * ```
 *
 * @public
 */
export class AjvInstanceValidator {
	private constructor() {}

	/** The engine, as an `InstanceValidator` layer. */
	static readonly layer: Layer.Layer<InstanceValidator.InstanceValidator> = Layer.succeed(
		InstanceValidator.InstanceValidator,
		{
			validate: (document, instance, options) =>
				Effect.try({
					try: () => {
						const ajv = makeInstanceAjv(document, options?.strict ?? true);
						const validate = ajv.compile(document);
						if (validate(instance)) {
							return [];
						}
						return (validate.errors ?? []).map(findingFromAjvError);
					},
					catch: (cause) => InstanceValidator.InstanceValidatorError.make({ cause }),
				}),
		},
	);
}
