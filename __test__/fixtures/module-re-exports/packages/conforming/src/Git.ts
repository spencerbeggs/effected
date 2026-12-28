import { run } from "./internal/run.js";

export { WriteError } from "./internal/parts.js";
export type { Options } from "./internal/parts.js";

const git = run;
export { git };
