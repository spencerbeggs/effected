import * as Context from "effect/Context";
import { BuildReport, DiagnosticEntry, EmittedFile, PassReport, ReportTimings, TargetGroupReport } from "./schema.js";

/** @public */
export type PassKind = PassReport["id"];

/** @public */
export interface DiagnosticInput {
	readonly source: DiagnosticEntry["source"];
	readonly level: DiagnosticEntry["level"];
	readonly text: string;
	readonly code?: string;
	readonly ciFatal?: boolean;
	readonly file?: string;
	readonly line?: number;
	readonly column?: number;
}

/** Mutable internal mirror of an emitted file, kept as a plain shape until snapshot constructs the class. */
interface MutableFile {
	path: string;
	bytes: number;
	gzip?: number;
}

interface MutablePass {
	files: MutableFile[];
	ms: number;
	failed?: boolean;
}

/**
 * The group the meta pass reports under: it runs once for every group and belongs to none.
 *
 * @public
 */
export const META_GROUP = "";

interface MutableGroup {
	id: string;
	entries: string[];
	passes: Map<PassKind, MutablePass>;
	warnings: DiagnosticEntry[];
	errors: DiagnosticEntry[];
	suppressed: DiagnosticEntry[];
	/** Tracks output paths already recorded for this group (first-write-wins dedup). */
	seenPaths: Set<string>;
	/** Tracks diagnostic keys already recorded for this group (first-write-wins dedup). */
	seenDiagnostics: Set<string>;
	/** Tracks suppressed diagnostic keys already recorded for this group (first-write-wins dedup). */
	seenSuppressed: Set<string>;
}

/**
 * Stateful build-event accumulator. The write surface is synchronous so it can be called directly
 * from tsdown's customLogger and API Extractor's messageCallback (both invoked synchronously).
 * `snapshot` builds the immutable BuildReport the Effect render pipeline consumes.
 * @public
 */
export class BuildCollector {
	private readonly groups = new Map<string, MutableGroup>();
	private meta: MutablePass | undefined;

	private metaPass(): MutablePass {
		this.meta ??= { files: [], ms: 0 };
		return this.meta;
	}

	private group(groupId: string): MutableGroup {
		let g = this.groups.get(groupId);
		if (g === undefined) {
			g = {
				id: groupId,
				entries: [],
				passes: new Map(),
				warnings: [],
				errors: [],
				suppressed: [],
				seenPaths: new Set(),
				seenDiagnostics: new Set(),
				seenSuppressed: new Set(),
			};
			this.groups.set(groupId, g);
		}
		return g;
	}

	private pass(groupId: string, pass: PassKind): MutablePass {
		const g = this.group(groupId);
		let p = g.passes.get(pass);
		if (p === undefined) {
			p = { files: [], ms: 0 };
			g.passes.set(pass, p);
		}
		return p;
	}

	registerGroup(groupId: string, entries: ReadonlyArray<string>): void {
		this.group(groupId).entries = [...entries];
	}

	recordEmitted(groupId: string, pass: PassKind, file: EmittedFile): void {
		const g = this.group(groupId);
		// For dual-format builds the dts pass re-emits the same .cjs chunk (to apply the cjs interop
		// footer). Count each output path once per group, attributed to the first pass that emits it.
		if (g.seenPaths.has(file.path)) return;
		g.seenPaths.add(file.path);
		this.pass(groupId, pass).files.push({
			path: file.path,
			bytes: file.bytes,
			...(file.gzip !== undefined ? { gzip: file.gzip } : {}),
		});
	}

	recordPassTiming(groupId: string, pass: PassKind, ms: number): void {
		this.pass(groupId, pass).ms += ms;
	}

	/** Marks a pass as not having finished. */
	markPassFailed(groupId: string, pass: PassKind): void {
		if (groupId === META_GROUP) this.metaPass().failed = true;
		else this.pass(groupId, pass).failed = true;
	}

	/** One file the meta pass wrote. The meta pass belongs to no group. */
	recordMeta(file: EmittedFile): void {
		this.metaPass().files.push({
			path: file.path,
			bytes: file.bytes,
			...(file.gzip !== undefined ? { gzip: file.gzip } : {}),
		});
	}

	recordMetaTiming(ms: number): void {
		this.metaPass().ms += ms;
	}

	/** What a pass has recorded so far. The meta pass is read under the empty group. */
	passTotals(
		groupId: string,
		pass: PassKind,
	): { readonly ms: number; readonly files: number; readonly bytes: number; readonly gzip: number } {
		const recorded = groupId === META_GROUP ? this.meta : this.groups.get(groupId)?.passes.get(pass);
		const files = recorded?.files ?? [];
		return {
			ms: recorded?.ms ?? 0,
			files: files.length,
			bytes: files.reduce((sum, file) => sum + file.bytes, 0),
			gzip: files.reduce((sum, file) => sum + (file.gzip ?? 0), 0),
		};
	}

	recordWarning(groupId: string, entry: DiagnosticInput): void {
		const g = this.group(groupId);
		const key = diagnosticKey(entry);
		if (g.seenDiagnostics.has(key)) return;
		g.seenDiagnostics.add(key);
		g.warnings.push(toEntry(entry));
	}

	recordError(groupId: string, entry: DiagnosticInput): void {
		const g = this.group(groupId);
		const key = diagnosticKey(entry);
		if (g.seenDiagnostics.has(key)) return;
		g.seenDiagnostics.add(key);
		g.errors.push(toEntry(entry));
	}

	recordSuppressed(groupId: string, entry: DiagnosticInput): void {
		const g = this.group(groupId);
		const key = diagnosticKey(entry);
		if (g.seenSuppressed.has(key)) return;
		g.seenSuppressed.add(key);
		g.suppressed.push(toEntry(entry));
	}

	snapshot(packageName: string): ReadonlyArray<BuildReport> {
		const targetGroups: TargetGroupReport[] = [];
		for (const g of this.groups.values()) {
			const passes: PassReport[] = [];
			let totalMs = 0;
			for (const [id, p] of g.passes) {
				// Copy every internal array so a caller mutating the snapshot cannot reach back into
				// collector state (each file becomes a fresh EmittedFile instance).
				const files = p.files.map(
					(f) => new EmittedFile({ path: f.path, bytes: f.bytes, ...(f.gzip !== undefined ? { gzip: f.gzip } : {}) }),
				);
				passes.push(new PassReport({ id, files, ms: p.ms, ...(p.failed === true ? { ok: false } : {}) }));
				totalMs += p.ms;
			}
			targetGroups.push(
				new TargetGroupReport({
					id: g.id,
					entries: [...g.entries],
					passes,
					warnings: [...g.warnings],
					errors: [...g.errors],
					suppressed: [...g.suppressed],
					timings: new ReportTimings({ totalMs }),
				}),
			);
		}
		const meta = this.meta;
		return [
			new BuildReport({
				package: packageName,
				targetGroups,
				...(meta !== undefined
					? {
							meta: new PassReport({
								id: "meta",
								files: meta.files.map((f) => new EmittedFile(f)),
								ms: meta.ms,
								...(meta.failed === true ? { ok: false } : {}),
							}),
						}
					: {}),
			}),
		];
	}
}

function diagnosticKey(input: DiagnosticInput): string {
	return [
		input.source,
		input.level,
		input.code ?? "",
		input.text,
		input.file ?? "",
		String(input.line ?? ""),
		String(input.column ?? ""),
	].join("\x00");
}

function toEntry(input: DiagnosticInput): DiagnosticEntry {
	return new DiagnosticEntry({
		source: input.source,
		level: input.level,
		text: input.text,
		...(input.code !== undefined ? { code: input.code } : {}),
		...(input.ciFatal !== undefined ? { ciFatal: input.ciFatal } : {}),
		...(input.file !== undefined ? { file: input.file } : {}),
		...(input.line !== undefined ? { line: input.line } : {}),
		...(input.column !== undefined ? { column: input.column } : {}),
	});
}

/** @public */
export class BuildCollectorTag extends Context.Service<BuildCollectorTag, BuildCollector>()(
	"@effected/bundler/BuildCollector",
) {}
