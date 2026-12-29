import { sealSpan } from "@effected/sample";
import * as Effect from "effect/Effect";

export const run = (body: Effect.Effect<void>) => Effect.withSpan("x")(body).pipe(sealSpan);
export const wrap = (body: Effect.Effect<void>, use: (...all: Array<unknown>) => void) => use(body, sealSpan);
export const tools = { sealSpan };
export const named = { sealSpan: sealSpan };
export const other = tools.sealSpan;
