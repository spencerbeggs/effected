import { parseResult } from "@effected/toml/Toml";
import { LocalDate } from "@effected/toml/TomlDateTime";
import { parseResult as documentResult } from "@effected/toml/TomlDocument";
import { modifyResult } from "@effected/toml/TomlFormat";

// No namespace is in scope here, so the emitted declaration has to reach the classes and the errors by specifiers of its own.
export const read = (text: string) => parseResult(text);
export const document = (text: string) => documentResult(text);
export const edit = (text: string) => modifyResult(text, ["port"], 8080);
export const day = () => LocalDate.make({ year: 2026, month: 12, day: 29 });
