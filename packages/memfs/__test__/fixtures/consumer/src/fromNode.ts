import { NodeDirectorySeed, NodeSyncFileSystem } from "@effected/memfs/node";

// The seed type is the main entry's: a declaration reaches it through `./MemoryFileSystem`, not through `./node`.
export const read = (directory: string) => NodeDirectorySeed.read(directory);
export const disk = () => NodeSyncFileSystem.layerWithPath;
