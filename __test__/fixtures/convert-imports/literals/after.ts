import * as SemVer from "@effected/sample/SemVer";
import * as SpanSeal from "@effected/sample/SpanSeal";

// sealSpan is named in a comment.
export const text = "sealSpan";
export const single = 'import { sealSpan } from "@effected/sample";';
export const plain = `parse sealSpan`;
export const filled = `sealSpan ${SpanSeal.seal(SemVer.parse(`parse ${text}`))} parse`;
export const tagged = String.raw`sealSpan ${SemVer.parse} \parse`;
export const pattern = /sealSpan|parse/g;
export const key = { "sealSpan": 1 };
