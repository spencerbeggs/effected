import { parseTreeResult } from "@effected/jsonc/Jsonc";
import { modifyResult } from "@effected/jsonc/JsoncFormat";

// No namespace is in scope here, so the emitted declaration has to reach the classes and the errors by specifiers of its own.
export const read = (text: string) => parseTreeResult(text);
export const edit = (text: string) => modifyResult(text, ["port"], 8080);
