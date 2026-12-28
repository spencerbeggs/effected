// What a confinement refusal is: the one place that builds the `PlatformError` a
// refusal fails with, and the readers that take its rule and its link back out.

import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import type { AtomicFileConfinementReason, AtomicFileLinkLeads } from "../../AtomicFileConfinement.js";

/** What an error says about a refusal: the rule, and the sentence. */
export interface Refused {
	readonly reason: AtomicFileConfinementReason;
	readonly description: string;
	readonly linkLeads?: AtomicFileLinkLeads | undefined;
	readonly danglingLink?: string | undefined;
	/** The file was replaced or removed while it was open, and no link is involved: a read may try again. */
	readonly replaced?: true;
}

/** A confinement refusal: a `PermissionDenied` `PlatformError` from `AtomicFile` itself. */
export const refuse = (target: string, refusal: Refused, method = "write"): PlatformError.PlatformError =>
	PlatformError.systemError({
		_tag: "PermissionDenied",
		module: "AtomicFile",
		method,
		pathOrDescriptor: target,
		description: refusal.description,
		cause: {
			refusal: refusal.reason,
			...(refusal.linkLeads === undefined ? {} : { linkLeads: refusal.linkLeads }),
			...(refusal.danglingLink === undefined ? {} : { danglingLink: refusal.danglingLink }),
		},
	});

/**
 * Whether `cause` is a confinement refusal: the `PermissionDenied` this package raises itself (`module: "AtomicFile"`)
 * and nothing the filesystem raised. `refuse` is the only place one is built.
 */
export const refused = (cause: PlatformError.PlatformError): boolean =>
	cause.reason._tag === "PermissionDenied" && cause.reason.module === "AtomicFile";

const CONFINEMENT_REASONS: Readonly<Record<AtomicFileConfinementReason, true>> = {
	outside: true,
	"linked-directory": true,
	"resolved-elsewhere": true,
	"linked-target": true,
	"resolves-outside": true,
	"opened-outside": true,
	changed: true,
};

/** What a refusal carries as its `cause`, where `refuse` put it; `undefined` for anything else. */
const carriedBy = (error: PlatformError.PlatformError): unknown => (refused(error) ? error.reason.cause : undefined);

/** The rule a refusal carries. */
export const reasonOf = (error: PlatformError.PlatformError): Option.Option<AtomicFileConfinementReason> => {
	const carried = carriedBy(error);
	return Predicate.hasProperty(carried, "refusal") &&
		typeof carried.refusal === "string" &&
		Object.hasOwn(CONFINEMENT_REASONS, carried.refusal)
		? Option.some(carried.refusal as AtomicFileConfinementReason)
		: Option.none();
};

/** Where the link behind a refusal leads, carried beside the rule. */
export const linkLeadsOf = (error: PlatformError.PlatformError): Option.Option<AtomicFileLinkLeads> => {
	const carried = carriedBy(error);
	return Predicate.hasProperty(carried, "linkLeads") &&
		(carried.linkLeads === "inside" || carried.linkLeads === "outside")
		? Option.some(carried.linkLeads)
		: Option.none();
};

/** The dangling link a refusal names, as a read error's optional field: `{}` when it names none, or is no refusal. */
export const danglingLinkOf = (error: PlatformError.PlatformError): { readonly danglingLink?: string } => {
	const carried = carriedBy(error);
	return Predicate.hasProperty(carried, "danglingLink") && typeof carried.danglingLink === "string"
		? { danglingLink: carried.danglingLink }
		: {};
};
