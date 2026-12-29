import { layerWith, makeHandle } from "@effected/memfs/MemoryFileSystem";

// No namespace is in scope here, so the emitted declaration has to reach the types by a specifier of its own.
export const seeded = () => layerWith({ "/a.txt": "a" });
export const open = () => makeHandle();
