import { Jsonc, JsoncEdit, JsoncFingerprint, JsoncFormat, JsoncNode, JsoncVisitor } from "@effected/jsonc";
import { Schema } from "effect";

// No return annotations: the emitted declarations have to name the classes and the errors themselves.
export const read = (text: string) => Jsonc.parseTree(text, Jsonc.ParseOptions.make({ disallowComments: true }));
export const edit = (text: string) => JsoncFormat.modify(text, ["port"], 8080);
export const details = (error: Jsonc.JsoncParseError) => error.errors;
export const options = () => JsoncEdit.FormattingOptions.make({ tabSize: 4 });
export const place = (node: JsoncNode.JsoncNode) => node.pathAt(3);
export const canonical = (value: unknown) => JsoncFingerprint.canonicalize(value);
export const events = (text: string) => JsoncVisitor.visit(text);
export const Change = Schema.Struct({ node: JsoncNode.JsoncNode, edit: JsoncEdit.JsoncEdit });
