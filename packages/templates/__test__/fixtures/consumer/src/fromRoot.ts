import { CommentStyle, ManagedSection, Section, SectionDialect, SectionDocument, SectionOutcome } from "@effected/templates";
import * as Effect from "effect/Effect";

// No return annotations: the emitted declarations have to name the values, the service and the errors themselves.
export const layer = () => ManagedSection.layerWith({ links: "replace" });
export const sync = (path: string, section: Section.Section) =>
	Effect.flatMap(ManagedSection.ManagedSection, (sections) => sections.sync(path, section));
export const id = (key: string) => Section.Id.make({ key, commentStyle: CommentStyle.hash });
export const dialect = () => SectionDialect.defaultDialect;
export const parsed = (text: string) => SectionDocument.parse(text);
export const rendered = (section: Section.Section) => SectionDialect.defaultDialect.renderResult(section);
export const created = (section: Section.Section) => SectionOutcome.SyncOutcome.Created({ section });
