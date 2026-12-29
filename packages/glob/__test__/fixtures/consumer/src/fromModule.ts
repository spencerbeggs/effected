import { compileResult } from "@effected/glob/GlobPattern";
import { compileResult as compileSet } from "@effected/glob/GlobSet";

// No namespace is in scope here, so the emitted declaration has to reach the classes and the error by specifiers of its own.
export const read = (source: string) => compileResult(source);
export const readSet = (patterns: ReadonlyArray<string>) => compileSet(patterns);
