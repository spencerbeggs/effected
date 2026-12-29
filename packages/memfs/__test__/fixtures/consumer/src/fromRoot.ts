import { MemoryFileSystem } from "@effected/memfs";
import { Effect } from "effect";

// `Volume` is one name, a value (the context key) and a type (the view the key holds).
export const has = (view: MemoryFileSystem.Volume, path: string): boolean => view.has(path);

// No return annotation: the emitted declaration has to name the view and the handle itself.
export const volume = Effect.gen(function* () {
	return yield* MemoryFileSystem.Volume;
});
export const handle = () => MemoryFileSystem.makeSync();
