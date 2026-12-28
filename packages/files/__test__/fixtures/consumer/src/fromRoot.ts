import { AtomicFile } from "@effected/files";

// No return annotation: the emitted declaration has to name the text and the read errors itself.
export const read = (path: string) => AtomicFile.readText(path);
