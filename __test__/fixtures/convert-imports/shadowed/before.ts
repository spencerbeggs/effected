import { parse, sealSpan } from "@effected/sample";

export const outer = sealSpan(parse("1.0.0"));
export const parameter = (sealSpan: (value: string) => string) => sealSpan("a");
export const local = () => {
	const parse = (value: string) => value;
	return { parse, text: parse("b") };
};
export const destructured = ({ parse }: { readonly parse: () => void }) => parse();
export const inner = <SemVer>(value: SemVer): SemVer => value;
