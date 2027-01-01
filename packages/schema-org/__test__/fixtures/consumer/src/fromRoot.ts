import { Conformance, JsonLdDocument, NodeRef, Person, TechArticle, Thing, Vocabulary } from "@effected/schema-org";

// No return annotations: the emitted declarations have to name the classes and the unions themselves.
export const person = (id: string) => Person.Person.make({ "@id": id });
export const article = (author: Person.Person) =>
	TechArticle.TechArticle.make({ "@id": "#intro", author: [NodeRef.to(author)] });
export const checked = (id: string) => NodeRef.toChecked(id);
export const assembled = (nodes: ReadonlyArray<JsonLdDocument.Node>) => JsonLdDocument.buildResult(nodes);
export const traced = (nodes: ReadonlyArray<JsonLdDocument.Node>) => JsonLdDocument.build(nodes);
export const first = (document: JsonLdDocument.JsonLdDocument) => document["@graph"][0];
export const issues = (document: JsonLdDocument.JsonLdDocument) => Conformance.check(document);
export const gate = (document: JsonLdDocument.JsonLdDocument, options: Conformance.Options) =>
	Conformance.validate(document, options);
export const release = () => Vocabulary.VERSION;
export const superseded = (term: string) => Vocabulary.supersededBy(term);
export const fields = Object.keys(Thing.Fields);
