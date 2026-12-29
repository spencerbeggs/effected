import { Yaml, YamlDocument, YamlEdit, YamlFormat, YamlLint, YamlNode, YamlVisitor } from "@effected/yaml";
import { Schema } from "effect";

const Port = Schema.Struct({ port: Schema.Number });

// No return annotations: the emitted declarations have to name the classes and the errors themselves.
export const read = (text: string) => Yaml.parse(text, Yaml.ParseOptions.make({ uniqueKeys: false }));
export const write = (value: unknown) => Yaml.stringify(value, Yaml.StringifyOptions.make({ indent: 4 }));
export const Ports = Yaml.schemaAllFromString(Port);
export const document = (text: string) => YamlDocument.parse(text);
export const diagnostics = (found: YamlDocument.YamlDocument) => found.errors;
export const edit = (text: string) => YamlFormat.modify(text, ["port"], 8080);
export const options = () => YamlFormat.FormatOptions.make({ preserveComments: false });
export const lint = (text: string) => YamlLint.lint(text, YamlLint.builtins, YamlLint.defaultConfig);
export const infer = (text: string) => YamlLint.inferStrictResult(text, YamlLint.builtins);
export const events = (text: string) => YamlVisitor.visit(text);
export const Change = Schema.Struct({ key: YamlNode.YamlScalar, edit: YamlEdit.YamlEdit });
