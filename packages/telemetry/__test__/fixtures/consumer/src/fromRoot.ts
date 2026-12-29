import { SpanSeal, SpawnMetrics } from "@effected/telemetry";

export const observe = SpawnMetrics.observeSpawn;
export const sealed = SpanSeal.seal;
