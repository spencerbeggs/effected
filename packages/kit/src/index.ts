/**
 * Platform-free primitives shared by every front end of an Effect v4 tool.
 *
 * @packageDocumentation
 */
export {
	CurrentDistribution,
	Distribution,
	DistributionField,
	distributionSuffix,
	withDistribution,
	withDistributionVersion,
} from "./Distribution.js";
export { DurationWords, type DurationWordsOptions, type DurationWordsUnit } from "./DurationWords.js";
export { ErrorText } from "./ErrorText.js";
export { Exclusive, type ExclusivePromiseOptions, type ExclusiveRunOptions, ExclusiveTimeout } from "./Exclusive.js";
export { LaunchContext, type ProjectDirInput, type ResolveInput } from "./LaunchContext.js";
export { PathContainment } from "./PathContainment.js";
export { type ProcessCwdHost, ProcessScope, ProcessScopeError } from "./ProcessScope.js";
export { ProcessTelemetry, type ProcessTelemetryOptions } from "./ProcessTelemetry.js";
export { Remediation } from "./Remediation.js";
export {
	type TelemetryFailure,
	type TelemetryFailureReplacement,
	TelemetryRedaction,
	type TelemetryRedactionOptions,
	type TelemetryRedactor,
} from "./TelemetryRedaction.js";
export { TraceLevel, type TraceLevelReading } from "./TraceLevel.js";
export {
	UntrustedText,
	type UntrustedTextBlockOptions,
	type UntrustedTextHazard,
	type UntrustedTextHazardKind,
	type UntrustedTextLineOptions,
	type UntrustedTextSpan,
} from "./UntrustedText.js";
