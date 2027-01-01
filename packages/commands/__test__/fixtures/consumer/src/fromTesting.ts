import { ScriptedSpawner } from "@effected/commands/testing";

export const spawner = ScriptedSpawner.make(() => ({ stdout: "1.0.0\n" }));
export const firstArgs = (double: ScriptedSpawner.ScriptedSpawner) => double.spawns[0]?.args;
