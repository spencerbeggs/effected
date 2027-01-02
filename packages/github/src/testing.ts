/**
 * Test doubles for a program that calls GitHub: a client over recorded
 * responses, and the two hosts a workflow artifact is downloaded from.
 *
 * @remarks
 * A separate entrypoint, so a runtime import graph never loads test code. Each
 * service's small `makeTest` and `layerTest` stay beside the service.
 *
 * @packageDocumentation
 */

/** A `GitHubClient` over recorded responses, which pages them and records each call. */
export * as GitHubFixtures from "./testing/GitHubFixtures.js";
/** GitHub's API and artifact storage in memory, for a program that downloads workflow artifacts. */
export * as TestArtifactServer from "./testing/TestArtifactServer.js";
