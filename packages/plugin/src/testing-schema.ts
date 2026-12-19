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
export { AjvInstanceValidator } from "@effected/engine/schema";
export {
	InstanceFinding,
	InstanceValidator,
	InstanceValidatorError,
	type InstanceValidatorOptions,
	type InstanceValidatorShape,
} from "@effected/schemastore";
