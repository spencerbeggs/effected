import { validateResult } from "@effected/schema-org/Conformance";
import { buildResult } from "@effected/schema-org/JsonLdDocument";
import { Person } from "@effected/schema-org/Person";

// No namespace is in scope here, so the emitted declarations have to reach the document and the errors by themselves.
export const assembled = (id: string) => buildResult([Person.make({ "@id": id })]);
export const gate = (document: Parameters<typeof validateResult>[0]) => validateResult(document);
