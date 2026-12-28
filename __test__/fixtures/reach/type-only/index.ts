import type { Stats } from "node:fs";

export type A = Stats;
export type B = import("node:path").ParsedPath;
export type C = typeof import("node:os");
// import "node:url";
export const text = 'import("node:util")';
