import { GlobPattern, GlobSet, Wildcard } from "@effected/glob";
import { Schema } from "effect";

// No return annotations: the emitted declarations have to name the classes and the error themselves.
export const read = (source: string) => GlobPattern.compile(source);
export const readSet = (patterns: ReadonlyArray<string>) => GlobSet.compile(patterns);
export const options = () => GlobPattern.GlobPatternOptions.make({ dot: true });
export const roots = (pattern: GlobPattern.GlobPattern) => pattern.enumerationRoots;
export const folded = () => Wildcard.WildcardOptions.make({ nocase: true });
export const Rule = Schema.Struct({ include: GlobPattern.GlobPattern, exclude: GlobSet.GlobSet });
