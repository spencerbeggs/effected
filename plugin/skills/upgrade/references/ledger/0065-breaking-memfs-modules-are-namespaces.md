---
id: "0065"
title: "memfs: MemoryFileSystem is a namespace, recorder, gate, marker and interleave are make* and ./node-sync is ./node"
kind: breaking
shows: typed
applies:
  "@effected/memfs": ">=0.39.0"
detect: ["(^|[^A-Za-z0-9_\"/])(NodeDirectorySeedOptions|MemoryFileSystem(Call|Dirent|ErrnoError|FaultHandler|FaultHandlers|FaultMethod|Faults|FaultsFactory|FileFaults|Gate|GateOptions|Handle|Interleave|InterleaveOptions|Marker|OnCall|Options|PortOptions|PortStats|PromisesFaults|PromisesFileSystem|ReadFileEncoding|Recorder|RecorderOptions|Seed|SeedDirectory|SeedEntry|SeedFile|SeedSpecial|SeedSymlink|SpecialType|Spies|SyncFaults|SyncFileSystem|TransientFault|Volume|VolumeStat))([^A-Za-z0-9_]|$)", "@effected/memfs/node-sync", "MemoryFileSystem\\.(recorder|gate|marker|interleave)[[:space:]]*\\("]
exclude: ["*.md"]
---

- `MemoryFileSystem` is now a module namespace, not a class of statics. `import { MemoryFileSystem } from "@effected/memfs"` and calls such as `MemoryFileSystem.layerWith(seed)` keep their spelling, except the four in the next point. Its members are also named exports of `@effected/memfs/MemoryFileSystem`. Check them against the installed `.d.ts`.
- `MemoryFileSystem.recorder`, `gate`, `marker` and `interleave` are `makeRecorder`, `makeGate`, `makeMarker` and `makeInterleave`. Their arguments, their results and the types `Recorder`, `Gate`, `Marker` and `Interleave` keep their shape and name.
- Each type that carried the `MemoryFileSystem` prefix is a member of the namespace, per the table below: `import type { MemoryFileSystemSeed } from "@effected/memfs"` becomes `MemoryFileSystem.Seed` off the namespace import.
- `@effected/memfs/node-sync` is `@effected/memfs/node`. `NodeSyncFileSystem` and `NodeDirectorySeed` are imported from it. It no longer re-exports the seed types: take `MemoryFileSystem.Seed` and the entry types from `@effected/memfs`.
- `NodeDirectorySeedOptions` is `NodeDirectorySeed.Options`.
- Where another entry names one of the old types or functions, write the new name.
- The `_tag` of a seed entry and the `Volume` context key are unchanged.
- Under esbuild, import the module subpath `@effected/memfs/MemoryFileSystem` to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `MemoryFileSystemCall` | `MemoryFileSystem.Call` |
| `MemoryFileSystemDirent` | `MemoryFileSystem.Dirent` |
| `MemoryFileSystemErrnoError` | `MemoryFileSystem.ErrnoError` |
| `MemoryFileSystemFaultHandler` | `MemoryFileSystem.FaultHandler` |
| `MemoryFileSystemFaultHandlers` | `MemoryFileSystem.FaultHandlers` |
| `MemoryFileSystemFaultMethod` | `MemoryFileSystem.FaultMethod` |
| `MemoryFileSystemFaults` | `MemoryFileSystem.Faults` |
| `MemoryFileSystemFaultsFactory` | `MemoryFileSystem.FaultsFactory` |
| `MemoryFileSystemFileFaults` | `MemoryFileSystem.FileFaults` |
| `MemoryFileSystemGate` | `MemoryFileSystem.Gate` |
| `MemoryFileSystemGateOptions` | `MemoryFileSystem.GateOptions` |
| `MemoryFileSystemHandle` | `MemoryFileSystem.Handle` |
| `MemoryFileSystemInterleave` | `MemoryFileSystem.Interleave` |
| `MemoryFileSystemInterleaveOptions` | `MemoryFileSystem.InterleaveOptions` |
| `MemoryFileSystemMarker` | `MemoryFileSystem.Marker` |
| `MemoryFileSystemOnCall` | `MemoryFileSystem.OnCall` |
| `MemoryFileSystemOptions` | `MemoryFileSystem.Options` |
| `MemoryFileSystemPortOptions` | `MemoryFileSystem.PortOptions` |
| `MemoryFileSystemPortStats` | `MemoryFileSystem.PortStats` |
| `MemoryFileSystemPromisesFaults` | `MemoryFileSystem.PromisesFaults` |
| `MemoryFileSystemPromisesFileSystem` | `MemoryFileSystem.PromisesFileSystem` |
| `MemoryFileSystemReadFileEncoding` | `MemoryFileSystem.ReadFileEncoding` |
| `MemoryFileSystemRecorder` | `MemoryFileSystem.Recorder` |
| `MemoryFileSystemRecorderOptions` | `MemoryFileSystem.RecorderOptions` |
| `MemoryFileSystemSeed` | `MemoryFileSystem.Seed` |
| `MemoryFileSystemSeedDirectory` | `MemoryFileSystem.SeedDirectory` |
| `MemoryFileSystemSeedEntry` | `MemoryFileSystem.SeedEntry` |
| `MemoryFileSystemSeedFile` | `MemoryFileSystem.SeedFile` |
| `MemoryFileSystemSeedSpecial` | `MemoryFileSystem.SeedSpecial` |
| `MemoryFileSystemSeedSymlink` | `MemoryFileSystem.SeedSymlink` |
| `MemoryFileSystemSpecialType` | `MemoryFileSystem.SpecialType` |
| `MemoryFileSystemSpies` | `MemoryFileSystem.Spies` |
| `MemoryFileSystemSyncFaults` | `MemoryFileSystem.SyncFaults` |
| `MemoryFileSystemSyncFileSystem` | `MemoryFileSystem.SyncFileSystem` |
| `MemoryFileSystemTransientFault` | `MemoryFileSystem.TransientFault` |
| `MemoryFileSystemVolume` | `MemoryFileSystem.Volume` |
| `MemoryFileSystemVolumeStat` | `MemoryFileSystem.VolumeStat` |
| `NodeDirectorySeedOptions` | `NodeDirectorySeed.Options` |
| `MemoryFileSystem.recorder` | `MemoryFileSystem.makeRecorder` |
| `MemoryFileSystem.gate` | `MemoryFileSystem.makeGate` |
| `MemoryFileSystem.marker` | `MemoryFileSystem.makeMarker` |
| `MemoryFileSystem.interleave` | `MemoryFileSystem.makeInterleave` |
