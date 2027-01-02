/**
 * Test doubles for a program that runs commands.
 *
 * @remarks
 * A separate entrypoint, so a runtime import graph never loads test code.
 *
 * @packageDocumentation
 */

/** A scripted `ChildProcessSpawner` that records what was spawned. */
export * as ScriptedSpawner from "./testing/ScriptedSpawner.js";
