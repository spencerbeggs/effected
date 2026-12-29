import { parse, sealSpan } from "@effected/sample";

let read: unknown;
let sealSpanOf: unknown;
({ read = parse, seal: sealSpanOf = sealSpan } = globalThis as Record<string, unknown>);
export const both = { parse, read, sealSpanOf };
