import type { ConfigCodec } from "@effected/config-file";
import * as Jsonc from "@effected/jsonc/Jsonc";
import * as Effect from "effect/Effect";
import { ConfigCodecError } from "./ConfigCodec.js";

/**
 * A `ConfigCodec` backed by `@effected/jsonc`: JSON with comments and
 * trailing commas.
 *
 * @remarks
 * Comments never survive a round-trip encode: `@effected/jsonc` writes a value
 * as plain JSON, so `stringify` here calls `JSON.stringify` directly and wraps
 * a thrown defect the same way `JsonCodec` does.
 * Both directions preserve the underlying failure structurally in `cause` —
 * never stringified.
 *
 * @public
 */
export const JsoncCodec: ConfigCodec = {
	name: "jsonc",
	parse: (raw) =>
		Jsonc.parse(raw).pipe(
			Effect.mapError((cause) => new ConfigCodecError({ codec: "jsonc", operation: "parse", cause })),
		),
	stringify: (value) =>
		Effect.try({
			try: () => JSON.stringify(value, null, 2),
			catch: (cause) => new ConfigCodecError({ codec: "jsonc", operation: "stringify", cause }),
		}),
};
