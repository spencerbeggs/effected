import * as SpanSeal from "@effected/sample/SpanSeal";
import * as Effect from "effect/Effect";

export const run = (body: Effect.Effect<void>) => Effect.withSpan("x")(body).pipe(SpanSeal.seal);
export const wrap = (body: Effect.Effect<void>, use: (...all: Array<unknown>) => void) => use(body, SpanSeal.seal);
export const tools = { sealSpan: SpanSeal.seal };
export const named = { sealSpan: SpanSeal.seal };
export const other = tools.sealSpan;
