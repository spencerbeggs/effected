import * as Run from "./internal/run.js";
import { run } from "./internal/run.js";
import * as Walk from "./Walk.js";

export { WriteError } from "./internal/parts.js";
export type { Options } from "./internal/parts.js";

const git = run;
export { git };

// A part of internal/ taken apart by name, and a value built from a call: neither passes on a module.
export const { run: again } = Run;
export const { size } = Walk.measure();
