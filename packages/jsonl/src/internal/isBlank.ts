import type * as LineSlice from "../LineSlice.js";

/** Whether a line carries nothing but whitespace. */
export const isBlank = (line: LineSlice.LineSlice): boolean => line.text.trim() === "";
