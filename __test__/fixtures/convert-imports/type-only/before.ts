import type { ParseOptions } from "@effected/sample";
import { InvalidRangeError, sealSpan } from "@effected/sample";

export interface Reader extends ParseOptions {
	readonly fail: (error: InvalidRangeError) => void;
	readonly seal: typeof sealSpan;
}
