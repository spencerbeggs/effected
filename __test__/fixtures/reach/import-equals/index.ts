import fs = require("node:fs");
import type os = require("node:os");
export import path = require("node:path");

export type A = typeof os;
export const read = fs.readFileSync;
