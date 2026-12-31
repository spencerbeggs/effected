import { parseResult } from "@effected/spdx/SpdxExpression";

// No namespace is in scope here, so the emitted declaration has to reach the union and the error by itself.
export const read = (input: string) => parseResult(input);
