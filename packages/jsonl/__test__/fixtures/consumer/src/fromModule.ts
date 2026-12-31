import { decodeResult } from "@effected/jsonl/Envelope";
import { parseResult, split } from "@effected/jsonl/Line";

// No namespace is in scope here, so the emitted declaration has to reach the types by a specifier of its own.
export const decode = () => decodeResult([], split("{}")[0]!);
export const parse = () => parseResult(split("{}")[0]!);
