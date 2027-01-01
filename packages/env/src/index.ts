/**
 * Effect-native environment detection: which agent or CI is running a program, what the terminal can do (colour
 * level, hyperlinks, columns), and which audience the output is for.
 *
 * @remarks
 * Every read goes through `Config`, `Stdio` and `Terminal`, never `process`, so a test swaps the environment with a layer:
 * `RuntimeEnv.layerTest`, `TerminalEnv.layerTest` and `Audience.layerTest`.
 *
 * @packageDocumentation
 */

/** Who the output is for: a person, an agent or a CI job. */
export * as Audience from "./Audience.js";
/** The names of the CI providers a runtime snapshot can hold. */
export * as CiName from "./CiName.js";
/** The colour support of one output stream. */
export * as ColorLevel from "./ColorLevel.js";
/** An environment variable that picks a mode within an audience. */
export * as EnvOverride from "./EnvOverride.js";
/** The agent host nearest the running process. */
export * as InnermostAgent from "./InnermostAgent.js";
/** Who is running the program: the agent, the CI run, the terminal and its session. */
export * as RuntimeEnv from "./RuntimeEnv.js";
/** Strip colour and attribute sequences from terminal text, or paint it. */
export * as Sgr from "./Sgr.js";
/** Read and write shell export files in one strict dialect. */
export * as ShellExports from "./ShellExports.js";
/** What the terminal can do, per stream. */
export * as TerminalEnv from "./TerminalEnv.js";
