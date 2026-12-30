import { Toml, TomlDateTime, TomlDocument, TomlEdit, TomlFormat, TomlNode, TomlVisitor } from "@effected/toml";
import { Schema } from "effect";

// No return annotations: the emitted declarations have to name the classes and the errors themselves.
export const read = (text: string) => Toml.parse(text);
export const write = (value: unknown) => Toml.stringify(value, Toml.StringifyOptions.make({ newline: "\r\n" }));
export const document = (text: string) => TomlDocument.parse(text);
export const diagnostics = (found: TomlDocument.TomlDocument) => found.diagnostics;
export const edit = (text: string) => TomlFormat.modify(text, ["port"], 8080);
export const options = () => TomlFormat.Options.make({ newline: "\n" });
export const day = () => TomlDateTime.LocalDate.make({ year: 2026, month: 12, day: 29 });
export const events = (text: string) => TomlVisitor.visit(text);
export const Change = Schema.Struct({ key: TomlNode.TomlKey, edit: TomlEdit.TomlEdit });
