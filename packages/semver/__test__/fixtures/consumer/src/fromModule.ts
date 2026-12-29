import { parse } from "@effected/semver/SemVer";

// No namespace is in scope here, so the emitted declaration has to reach the class and its error by specifiers of its own.
export const read = (input: string) => parse(input);
