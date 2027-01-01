import { NodeResolver } from "@effected/runtimes/NodeResolver";
import { sha256 } from "@effected/runtimes/RuntimeChecksum";
import { resolve } from "@effected/runtimes/RuntimeDistribution";
import * as Effect from "effect/Effect";

// No namespace is in scope here, so the emitted declarations have to reach the classes and the errors by themselves.
export const latest = Effect.flatMap(NodeResolver, (resolver) => resolver.resolve());
export const node = (version: string) => resolve("node", { version, os: "linux", arch: "x64" });
export const digest = (distribution: Parameters<typeof sha256>[0]) => sha256(distribution);
