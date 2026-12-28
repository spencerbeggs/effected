import { write } from "@effected/files/AtomicFile";

// No namespace is in scope here, so the emitted declaration has to reach the error by a specifier of its own.
export const save = (path: string, text: string) => write(path, text);
