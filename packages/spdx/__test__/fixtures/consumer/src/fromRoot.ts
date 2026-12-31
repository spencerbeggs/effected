import { License, LicenseException, SpdxExpression } from "@effected/spdx";

// No return annotations: the emitted declarations have to name the classes and the error themselves.
export const read = (input: string) => SpdxExpression.parse(input);
export const readLicense = (id: string) => License.parseResult(id);
export const readException = (id: string) => LicenseException.parse(id);
export const licenses = (expression: SpdxExpression.SpdxExpression) => SpdxExpression.licensesOf(expression);
export const Field = SpdxExpression.FromString;
