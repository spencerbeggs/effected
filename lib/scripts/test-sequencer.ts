/**
 * Vitest's sequencer with its shards balanced by measured time (`lib/scripts/test-shards.ts`).
 *
 * @remarks
 * Without `--shard` it is Vitest's own: `shard` is not called and `sort` adds nothing.
 */
import { relative } from "node:path";
import type { TestSpecification } from "vitest/node";
import { BaseSequencer } from "vitest/node";
import { assignShards, secondsOf, tableOf } from "./test-shards.js";
import { parseTier } from "./test-tiers.js";

export class ShardSequencer extends BaseSequencer {
	/** The measured times of the tier this run selects. */
	private readonly seconds = tableOf(parseTier(process.env.EFFECTED_TEST_TIER));

	override async shard(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
		const shard = this.ctx.config.shard;
		if (!shard) return files;
		const shards = assignShards(
			files,
			shard.count,
			(spec) => ({
				project: spec.project.name,
				path: this.pathOf(spec),
				pool: spec.pool,
			}),
			this.seconds,
		);
		// Vitest has already refused an index outside `1..count`.
		return shards[shard.index - 1] ?? [];
	}

	/**
	 * When sharding, the slowest file first. Vitest orders by the times of its last run, and CI has none, so it falls
	 * back to project name and file size, which can start a file of minutes last and leave one worker running alone.
	 * Files of equal time, and sequence groups, keep Vitest's order.
	 */
	override async sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
		const sorted = await super.sort(files);
		if (!this.ctx.config.shard) return sorted;
		return sorted.sort(
			(a, b) =>
				a.project.config.sequence.groupOrder - b.project.config.sequence.groupOrder ||
				secondsOf(this.pathOf(b), this.seconds) - secondsOf(this.pathOf(a), this.seconds),
		);
	}

	/** Repo-relative, so that a shard does not depend on where the repository is checked out. */
	private pathOf(spec: TestSpecification): string {
		return relative(this.ctx.config.root, spec.moduleId).split("\\").join("/");
	}
}
