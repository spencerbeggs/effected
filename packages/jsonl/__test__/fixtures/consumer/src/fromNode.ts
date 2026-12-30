import { JournalFile, NodeJournalWatcher } from "@effected/jsonl/node";

export const read = (path: string) => JournalFile.readFromResult(path);
export const watcher = () => NodeJournalWatcher.layer;
