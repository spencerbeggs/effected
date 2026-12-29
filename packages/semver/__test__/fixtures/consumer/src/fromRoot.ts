import { Range, SemVer, VersionCache, VersionDiff } from "@effected/semver";
import { Effect, Schema } from "effect";

// No return annotations: the emitted declarations have to name the classes and the errors themselves.
export const read = (input: string) => SemVer.parse(input);
export const next = (version: SemVer.SemVer) => version.bump;
export const overlap = (self: Range.Range, that: Range.Range) => Range.intersectResult(self, that);
export const change = (from: SemVer.SemVer, to: SemVer.SemVer) => VersionDiff.between(from, to);
export const newest = Effect.flatMap(VersionCache.VersionCache, (cache) => cache.latest());
export const Release = Schema.Struct({ version: SemVer.SemVer, engines: Range.FromString });
