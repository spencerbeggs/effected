import { CommandNeutralizer, WorkflowCommand } from "@effected/github-commands";

// No annotations: the emitted declarations have to name each function's parameters themselves.
export const annotate = WorkflowCommand.error;
export const neutralize = CommandNeutralizer.text;
