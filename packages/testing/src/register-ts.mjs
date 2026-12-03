// `node --import <this file> fixture.mts` runs a fixture against the workspace's package sources without a build.
// Workspace links resolve to each sibling's `src/`, whose modules import each other with `.js` specifiers that plain
// type stripping cannot resolve, so the fixture runs under tsx. `tsx` is the workspace root's devDependency alone; this
// file resolves it from there.
import "tsx";
