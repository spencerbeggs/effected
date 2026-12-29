import { parse, sealSpan } from "@effected/sample";

// sealSpan is named in a comment.
export const text = "sealSpan";
export const single = 'import { sealSpan } from "@effected/sample";';
export const plain = `parse sealSpan`;
export const filled = `sealSpan ${sealSpan(parse(`parse ${text}`))} parse`;
export const tagged = String.raw`sealSpan ${parse} \parse`;
export const pattern = /sealSpan|parse/g;
export const key = { "sealSpan": 1 };
