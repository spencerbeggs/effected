/**
 * The text of a folded block scalar (`>`) from its body lines, each without
 * its indentation, before chomping (YAML 1.2 §8.1.3). Adjacent lines join with
 * a space. A line that starts with white space keeps the breaks around it, and
 * each empty line is one break.
 */
export function foldBlockLines(lines: ReadonlyArray<string>): string {
	let result = "";
	let hadContent = false;
	let previousIsSpaced = false;
	let previousIsEmpty = false;
	for (const line of lines) {
		if (line === "") {
			result += "\n";
			previousIsEmpty = true;
			continue;
		}
		const isSpaced = line[0] === " " || line[0] === "\t";
		if (hadContent) {
			if (isSpaced || previousIsSpaced) result += "\n";
			// Reading the last character back from `result` would copy it whole for each line.
			else if (!previousIsEmpty) result += " ";
		}
		result += line;
		hadContent = true;
		previousIsSpaced = isSpaced;
		previousIsEmpty = false;
	}
	return result;
}
