/**
 * The ancestors of `span` among `spans`, nearest first and root last, found by span id: the walk both
 * `SpanCapture.ancestors` and `OtlpCollector.ancestors` answer, over their own span shapes.
 *
 * @remarks
 * It follows `parentOf` to the span in `spans` with that id, and ends at a span with no parent, at a parent that is not
 * in `spans`, at the first ancestor named `until` (answered last), or at a span it has already passed. The first span
 * of an id wins when `spans` holds two.
 */
export const walkAncestors = <S extends { readonly name: string; readonly spanId: string }>(
	spans: ReadonlyArray<S>,
	span: S,
	parentOf: (span: S) => string | undefined,
	until: string | undefined,
): ReadonlyArray<S> => {
	const byId = new Map<string, S>();
	for (const candidate of spans) if (!byId.has(candidate.spanId)) byId.set(candidate.spanId, candidate);
	const seen = new Set<string>([span.spanId]);
	const chain: Array<S> = [];
	let parentId = parentOf(span);
	while (parentId !== undefined && !seen.has(parentId)) {
		const parent = byId.get(parentId);
		if (parent === undefined) break;
		chain.push(parent);
		if (parent.name === until) break;
		seen.add(parent.spanId);
		parentId = parentOf(parent);
	}
	return chain;
};
