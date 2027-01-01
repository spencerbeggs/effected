import type { ColorLevel } from "@effected/env/ColorLevel";
import { CurrentRuntimeEnv, layerFromEnv } from "@effected/env/RuntimeEnv";
import { strip } from "@effected/env/Sgr";
import { decodeResult, parse } from "@effected/env/ShellExports";
import { colorLevel, TerminalEnv } from "@effected/env/TerminalEnv";
import * as Effect from "effect/Effect";

// No namespace is in scope here, so the emitted declarations have to reach the classes and the errors by themselves.
export const snapshot = Effect.map(CurrentRuntimeEnv, (env) => env);
export const provider = Effect.map(CurrentRuntimeEnv, (env) => env.ci);
export const environment = (record: Record<string, string>) => layerFromEnv(record);
export const exported = (text: string) => parse(text);
export const decoded = (bytes: Uint8Array) => decodeResult(bytes);
export const level = colorLevel("stdout");
export const terminal = Effect.map(TerminalEnv, (env) => env);
export const atLeastBasic = (found: ColorLevel) => found !== "none";
export const plain = (text: string) => strip(text);
