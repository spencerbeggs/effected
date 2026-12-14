// @module-tag int
// The host half of DirectoryWriteContract.ts: the kernel enforces directory
// write permission itself, so the same cases the memory volume answers through
// `MemoryFileSystem.directoryWritePermission` run here with no fault at all.
// Skipped as root, which the kernel lets past every mode bit.

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { directoryWriteSuite } from "../DirectoryWriteContract.js";

directoryWriteSuite("node", NodeFileSystem.layer, { skip: process.getuid?.() === 0 });
