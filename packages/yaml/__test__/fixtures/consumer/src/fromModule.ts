import { FromString, parseResult } from "@effected/yaml/Yaml";
import { parseResult as documentResult } from "@effected/yaml/YamlDocument";
import { modifyResult } from "@effected/yaml/YamlFormat";
import { builtins, defaultConfig, fixReportResult } from "@effected/yaml/YamlLint";
import { tokenizeResult } from "@effected/yaml/YamlToken";
import { Schema } from "effect";

// No namespace is in scope here, so the emitted declaration has to reach the classes and the errors by specifiers of its own.
export const read = (text: string) => parseResult(text);
export const document = (text: string) => documentResult(text);
export const edit = (text: string) => modifyResult(text, ["port"], 8080);
export const fix = (text: string) => fixReportResult(text, builtins, defaultConfig);
export const tokens = (text: string) => tokenizeResult(text);
export const File = Schema.Struct({ body: FromString });
