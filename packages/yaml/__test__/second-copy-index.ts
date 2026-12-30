// A `LineIndex` stand-in from a second installed copy of `@effected/source`,
// for the type-level interop tests. Same public surface, its own `private`
// members, so it is NOT assignable to this copy's `LineIndex.LineIndex` class.

import * as LineIndex from "@effected/source/LineIndex";
import type * as SourceDiagnostic from "@effected/source/SourceDiagnostic";
import type * as SourcePosition from "@effected/source/SourcePosition";
import type * as SourceRange from "@effected/source/SourceRange";
import type * as SourceSpan from "@effected/source/SourceSpan";

/**
 * A stand-in for `LineIndex` loaded from a second installed copy: the same
 * public surface and its own `private` members, which is exactly what makes
 * the two classes incompatible.
 */
export class SecondCopyLineIndex {
	private constructor(private readonly starts: LineIndex.LineIndex) {}
	static make(text: string): SecondCopyLineIndex {
		return new SecondCopyLineIndex(LineIndex.make(text));
	}
	get text(): string {
		return this.starts.text;
	}
	get lineBreaks(): LineIndex.LineBreaks {
		return this.starts.lineBreaks;
	}
	get lineCount(): number {
		return this.starts.lineCount;
	}
	lineAt(offset: number): number {
		return this.starts.lineAt(offset);
	}
	lineStart(line: number): number {
		return this.starts.lineStart(line);
	}
	lineEnd(line: number): number {
		return this.starts.lineEnd(line);
	}
	lineText(line: number): string {
		return this.starts.lineText(line);
	}
	positionAt(offset: number): SourcePosition.SourcePosition {
		return this.starts.positionAt(offset);
	}
	offsetAt(position: SourcePosition.SourcePosition): number {
		return this.starts.offsetAt(position);
	}
	spanOf(range: SourceRange.SourceRange): SourceSpan.SourceSpan {
		return this.starts.spanOf(range);
	}
	rangeOf(span: SourceSpan.SourceSpan): SourceRange.SourceRange {
		return this.starts.rangeOf(span);
	}
	locationOf(range: SourceRange.SourceRange): SourceDiagnostic.SourceLocation {
		return this.starts.locationOf(range);
	}
}
