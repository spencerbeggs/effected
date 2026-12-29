import { SemVer } from "@effected/sample";
import * as Effect from "effect/Effect";
// The second statement of the package.
import type { SemVer as Version } from "@effected/sample";
import { parse, sealSpan } from "@effected/sample";

export const first = (version: Version) => Effect.succeed(SemVer.parse(String(version)));
export const second = sealSpan(parse("1.0.0"));
