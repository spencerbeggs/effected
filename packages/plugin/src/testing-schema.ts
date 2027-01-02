/**
 * Validates a value against a JSON Schema document inside a test, with the engine `effected schema validate` runs.
 *
 * @remarks
 * A test that checks sample files against a generated schema document needs no child process: provide
 * `AjvInstanceValidator.layer` and call `InstanceValidator.validate`, which answers the findings, or an empty list for a
 * value the document allows. Draft-07 and 2020-12 documents are supported.
 *
 * Like `@effected/plugin/testing`, this entry imports `effect` from the project that imports it. It is an entry of its
 * own because it carries `ajv`.
 *
 * @example
 * ```ts
 * import { AjvInstanceValidator, InstanceValidator } from "@effected/plugin/testing/schema";
 * import { Effect } from "effect";
 *
 * const findings = Effect.gen(function* () {
 *   const validator = yield* InstanceValidator;
 *   return yield* validator.validate({ type: "object", additionalProperties: false }, { extra: 1 });
 * }).pipe(Effect.provide(AjvInstanceValidator.layer));
 * // one finding: path "", message 'must NOT have additional properties: "extra"'
 * ```
 *
 * @packageDocumentation
 */

import * as InstanceValidators from "@effected/schemastore/InstanceValidator";
import type * as Layer from "effect/Layer";

export { AjvInstanceValidator } from "@effected/engine/schema";
export {
	Finding as InstanceFinding,
	InstanceValidatorError,
	type Options as InstanceValidatorOptions,
	type Shape as InstanceValidatorShape,
} from "@effected/schemastore/InstanceValidator";

// The service class itself, with the layers a test reads off it assigned to it. A wrapper would be another key than the
// one the engine's layer provides. Each signature is written out: `typeof layerNoop` would reach the built declarations
// as a name no entry exports.

/**
 * The service that validates a value against a JSON Schema document.
 *
 * @remarks
 * Provide `AjvInstanceValidator.layer` for the real engine, `InstanceValidator.noop` to switch validation off, or
 * `InstanceValidator.layerTest` to stub it.
 *
 * @public
 */
export const InstanceValidator: typeof InstanceValidators.InstanceValidator & {
	/** Validation switched off: every value passes with no findings. */
	readonly noop: Layer.Layer<InstanceValidators.InstanceValidator>;
	/** A double of the service, whose members die unless the overrides give them. */
	readonly makeTest: (overrides?: Partial<InstanceValidators.Shape>) => InstanceValidators.Shape;
	/** `makeTest` as a layer. */
	readonly layerTest: (
		overrides?: Partial<InstanceValidators.Shape>,
	) => Layer.Layer<InstanceValidators.InstanceValidator>;
} = Object.assign(InstanceValidators.InstanceValidator, {
	noop: InstanceValidators.layerNoop,
	makeTest: InstanceValidators.makeTest,
	layerTest: InstanceValidators.layerTest,
});

/**
 * The identity of the `InstanceValidator` service, as it stands in the requirements of an effect.
 *
 * @public
 */
export type InstanceValidator = InstanceValidators.InstanceValidator;
