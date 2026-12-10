/**
 * Test tooling for code that drives git against a remote: `GitFixture`, an isolated git environment with the layer
 * that hands it to `Git`'s live layer, and `GitFixture.makeRemote`, a seeded bare repository reached over `file://`.
 *
 * @remarks
 * A separate entrypoint, so a runtime import graph never loads test code. This module is an entry point that
 * api-extractor models as its own surface, so every type its signatures name is re-exported here.
 *
 * @packageDocumentation
 */
export {
	type GitCall,
	type GitEnvOverOptions,
	type GitFaultHandlers,
	type GitFaults,
	GitFixture,
	GitFixtureError,
	type GitFixtureIsolatedOptions,
	type GitFixtureLayerOptions,
	type GitFixtureOptions,
	type GitRecorder,
	type GitRecorderOptions,
	type GitSpawn,
	type GitSpawnConfig,
	type LocalRemote,
	type LocalRemotePushOptions,
	type MakeRemoteOptions,
	type NetworkRemote,
	type OutsideRepository,
	type RecordSpawnsOptions,
} from "./testing/GitFixture.js";
