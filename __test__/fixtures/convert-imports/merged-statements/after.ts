import * as SemVer from "@effected/sample/SemVer";
import * as SpanSeal from "@effected/sample/SpanSeal";
import * as Effect from "effect/Effect";
// The second statement of the package.

export const first = (version: SemVer.SemVer) => Effect.succeed(SemVer.parse(String(version)));
export const second = SpanSeal.seal(SemVer.parse("1.0.0"));
