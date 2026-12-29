import type * as SemVer from "@effected/sample/SemVer";
import type * as Range from "@effected/sample/Range";
import type * as SpanSeal from "@effected/sample/SpanSeal";

export interface Reader extends SemVer.ParseOptions {
	readonly fail: (error: Range.InvalidRangeError) => void;
	readonly seal: typeof SpanSeal.seal;
}
