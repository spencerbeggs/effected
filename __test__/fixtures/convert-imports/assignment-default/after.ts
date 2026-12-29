import * as SemVer from "@effected/sample/SemVer";
import * as SpanSeal from "@effected/sample/SpanSeal";

let read: unknown;
let sealSpanOf: unknown;
({ read = SemVer.parse, seal: sealSpanOf = SpanSeal.seal } = globalThis as Record<string, unknown>);
export const both = { parse: SemVer.parse, read, sealSpanOf };
