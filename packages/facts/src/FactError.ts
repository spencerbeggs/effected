// The two errors of a failed fact. The graph constructs them, so they are declared in internal/ and re-exported here.

export { FactCycleError, FactError } from "./internal/factError.js";
