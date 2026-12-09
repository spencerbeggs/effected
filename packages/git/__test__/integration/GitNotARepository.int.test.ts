// @module-tag int
// Git.makeNotARepository against a REAL git outside any repository: every member the double fails or answers is run
// through Git.layer in a scoped temp directory (a ceiling keeps git from finding a repository above it) and through
// the double, and the two exits must be the same error class with the same fields, or the same value. This suite is
// what keeps the double from drifting when git or the live classification changes. Nothing reaches the network.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, FileSystem, Layer, Path } from "effect";
import type { GitShape } from "../../src/Git.js";
import { Git } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

/** One call of a member, made against the live layer and against the double with the same arguments. */
type Call = (git: GitShape, cwd: string, root: string) => Effect.Effect<unknown, unknown>;

/**
 * The calls the double fails or answers, keyed by a label naming the member (and the variant, after a space). Each
 * variant is an argument shape the double answers differently or builds different `args` for.
 */
const CASES: Readonly<Record<string, Call>> = {
	show: (git, cwd) => git.show(cwd, "HEAD", "f.txt"),
	lsTree: (git, cwd) => git.lsTree(cwd, "HEAD"),
	refExists: (git, cwd) => git.refExists(cwd, "HEAD"),
	mergeBase: (git, cwd) => git.mergeBase(cwd, "HEAD", "main"),
	mergeBaseOption: (git, cwd) => git.mergeBaseOption(cwd, "HEAD", "main"),
	changedFiles: (git, cwd) => git.changedFiles(cwd, { base: "main", head: "HEAD" }),
	"changedFiles relative renames": (git, cwd) =>
		git.changedFiles(cwd, { base: "main", head: "HEAD", relative: true, renames: true }),
	workingChanges: (git, cwd) => git.workingChanges(cwd),
	"workingChanges relative no-renames": (git, cwd) => git.workingChanges(cwd, { relative: true, renames: false }),
	revParse: (git, cwd) => git.revParse(cwd, "HEAD"),
	checkout: (git, cwd) => git.checkout(cwd, "main"),
	checkoutExpecting: (git, cwd) => git.checkoutExpecting(cwd, "main", []),
	fetch: (git, cwd) => git.fetch(cwd, { ref: "main" }),
	fetchAny: (git, cwd) => git.fetchAny(cwd, { ref: "main" }),
	fetchRefspecs: (git, cwd) => git.fetchRefspecs(cwd, { refspecs: ["main"] }),
	fetchUnshallow: (git, cwd) => git.fetchUnshallow(cwd),
	isShallow: (git, cwd) => git.isShallow(cwd),
	commitsThatAdd: (git, cwd) => git.commitsThatAdd(cwd, ["f.txt"]),
	reset: (git, cwd) => git.reset(cwd),
	clean: (git, cwd) => git.clean(cwd),
	restore: (git, cwd) => git.restore(cwd, ["f.txt"]),
	branchCreate: (git, cwd) => git.branchCreate(cwd, "b"),
	branchDelete: (git, cwd) => git.branchDelete(cwd, "b"),
	submoduleUpdate: (git, cwd) => git.submoduleUpdate(cwd),
	submoduleAdd: (git, cwd, root) => git.submoduleAdd(cwd, { url: `${root}/nowhere`, path: "sub" }),
	submoduleStatus: (git, cwd) => git.submoduleStatus(cwd),
	submoduleInit: (git, cwd) => git.submoduleInit(cwd),
	submoduleDeinit: (git, cwd) => git.submoduleDeinit(cwd, { all: true }),
	submoduleSync: (git, cwd) => git.submoduleSync(cwd),
	submoduleSetUrl: (git, cwd, root) => git.submoduleSetUrl(cwd, "sub", `${root}/nowhere`),
	submoduleSetBranch: (git, cwd) => git.submoduleSetBranch(cwd, "sub", { branch: "main" }),
	submoduleAbsorbgitdirs: (git, cwd) => git.submoduleAbsorbgitdirs(cwd),
	submoduleForeach: (git, cwd) => git.submoduleForeach(cwd, "true"),
	sparseCheckoutSet: (git, cwd) => git.sparseCheckoutSet(cwd, ["a"], { cone: true }),
	sparseCheckoutDisable: (git, cwd) => git.sparseCheckoutDisable(cwd),
	sparseCheckoutList: (git, cwd) => git.sparseCheckoutList(cwd),
	aheadBehind: (git, cwd) => git.aheadBehind(cwd, "HEAD", "main"),
	followState: (git, cwd) => git.followState(cwd),
	workTreeState: (git, cwd) => git.workTreeState(cwd),
	operationInProgress: (git, cwd) => git.operationInProgress(cwd),
	submoduleState: (git, cwd) => git.submoduleState(cwd, "sub"),
	submoduleUrlBase: (git, cwd) => git.submoduleUrlBase(cwd),
	mergeFastForward: (git, cwd) => git.mergeFastForward(cwd, "main"),
	infoExcludeList: (git, cwd) => git.infoExcludeList(cwd),
	infoExcludeAdd: (git, cwd) => git.infoExcludeAdd(cwd, "x"),
	configSet: (git, cwd) => git.configSet(cwd, "a.b", "secret-value"),
	configAdd: (git, cwd) => git.configAdd(cwd, "a.b", "secret-value"),
	add: (git, cwd) => git.add(cwd, ["f.txt"]),
	nameStatus: (git, cwd) => git.nameStatus(cwd, { base: "main" }),
	"nameStatus head relative no-renames": (git, cwd) =>
		git.nameStatus(cwd, { base: "main", head: "HEAD", relative: true, renames: false }),
	unstagedChanges: (git, cwd) => git.unstagedChanges(cwd),
	"unstagedChanges ignoreSubmodules none": (git, cwd) =>
		git.unstagedChanges(cwd, { ignoreSubmodules: "none", relative: true, renames: true }),
	stagedChanges: (git, cwd) => git.stagedChanges(cwd),
	"stagedChanges relative renames": (git, cwd) => git.stagedChanges(cwd, { relative: true, renames: true }),
	untrackedFiles: (git, cwd) => git.untrackedFiles(cwd),
	ignoredFiles: (git, cwd) => git.ignoredFiles(cwd),
	defaultBranch: (git, cwd) => git.defaultBranch(cwd),
	currentBranch: (git, cwd) => git.currentBranch(cwd),
	repoRoot: (git, cwd) => git.repoRoot(cwd),
	commonDir: (git, cwd) => git.commonDir(cwd),
	gitDir: (git, cwd) => git.gitDir(cwd),
	treeIdentity: (git, cwd) => git.treeIdentity(cwd),
	upstream: (git, cwd) => git.upstream(cwd),
	"configGet local": (git, cwd) => git.configGet(cwd, "a.b", { scope: "local" }),
	"configGet worktree": (git, cwd) => git.configGet(cwd, "a.b", { scope: "worktree" }),
	remoteUrl: (git, cwd) => git.remoteUrl(cwd),
	commitInfo: (git, cwd) => git.commitInfo(cwd),
	log: (git, cwd) => git.log(cwd),
	status: (git, cwd) => git.status(cwd),
	remoteAdd: (git, cwd, root) => git.remoteAdd(cwd, "o", `${root}/nowhere`),
	remoteRemove: (git, cwd) => git.remoteRemove(cwd, "o"),
	remoteSetUrl: (git, cwd, root) => git.remoteSetUrl(cwd, "o", `${root}/nowhere`),
	stashPush: (git, cwd) => git.stashPush(cwd),
	stashPop: (git, cwd) => git.stashPop(cwd),
	stashApply: (git, cwd) => git.stashApply(cwd),
	stashDrop: (git, cwd) => git.stashDrop(cwd),
	stashList: (git, cwd) => git.stashList(cwd),
	branchList: (git, cwd) => git.branchList(cwd),
	tagCreate: (git, cwd) => git.tagCreate(cwd, "t"),
	tagDelete: (git, cwd) => git.tagDelete(cwd, "t"),
	tagList: (git, cwd) => git.tagList(cwd),
	forEachRef: (git, cwd) => git.forEachRef(cwd),
	revList: (git, cwd) => git.revList(cwd, "HEAD"),
	commit: (git, cwd) => git.commit(cwd, "m"),
	workTreePatch: (git, cwd) => git.workTreePatch(cwd, "HEAD"),
	workTreePatchEntries: (git, cwd) => git.workTreePatchEntries(cwd, "HEAD"),
	wouldOverwrite: (git, cwd) => git.wouldOverwrite(cwd, "HEAD"),
	objectInfo: (git, cwd) => git.objectInfo(cwd, "HEAD"),
	readObject: (git, cwd) => git.readObject(cwd, "a".repeat(40)),
	"hashObject write": (git, cwd) => git.hashObject(cwd, "x", { write: true }),
	conflictMarkers: (git, cwd) => git.conflictMarkers(cwd),
	push: (git, cwd) => git.push(cwd),
	pull: (git, cwd) => git.pull(cwd),
	"configList local": (git, cwd) => git.configList(cwd, { scope: "local" }),
	"configList worktree": (git, cwd) => git.configList(cwd, { scope: "worktree" }),
	configUnset: (git, cwd) => git.configUnset(cwd, "a.b"),
	"configUnset all": (git, cwd) => git.configUnset(cwd, "a.b", { all: true }),
	configRemoveSection: (git, cwd) => git.configRemoveSection(cwd, "a"),
	configRenameSection: (git, cwd) => git.configRenameSection(cwd, "a", "b"),
	rm: (git, cwd) => git.rm(cwd, ["f.txt"]),
	mv: (git, cwd) => git.mv(cwd, "f.txt", "g.txt"),
	checkIgnore: (git, cwd) => git.checkIgnore(cwd, ["f.txt"]),
	worktreeAdd: (git, cwd, root) => git.worktreeAdd(cwd, `${root}/wt`),
	worktreeList: (git, cwd) => git.worktreeList(cwd),
	worktreeRemove: (git, cwd, root) => git.worktreeRemove(cwd, `${root}/wt`),
	lsFiles: (git, cwd) => git.lsFiles(cwd),
};

/**
 * The members the double leaves dying for every argument, because the live answer outside a repository depends on
 * something besides the directory. Members that die only for some arguments (`hashObject` without `write`, the config
 * reads at other scopes, the config writes with a `file`) have a covered variant in `CASES` instead.
 */
const DYING: ReadonlyArray<keyof GitShape> = [
	"diffFile",
	"clone",
	"lfsInstall",
	"lfsFetch",
	"remoteHead",
	"init",
	"version",
	"lsRemote",
	"apply",
	"applyReport",
	"raw",
	"hashFile",
	"configListWithScope",
	"configGetAll",
];

/** The parts of an exit the double must reproduce: the error class and fields, or the value. */
const comparable = (exit: Exit.Exit<unknown, unknown>) => {
	if (Exit.isSuccess(exit)) return { value: exit.value };
	const failure = exit.cause.reasons.find(Cause.isFailReason);
	if (failure === undefined) return { defect: Cause.pretty(exit.cause) };
	const error = failure.error;
	return { tag: (error as { readonly _tag: string })._tag, fields: { ...(error as object) } };
};

const LiveLayer = Layer.provideMerge(Git.layer, NodeServices.layer);

/** A scoped plain directory with one file, under a parent git is told not to look above. */
const outside = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "git-not-a-repository-" }));
	const cwd = path.join(root, "plain");
	yield* fs.makeDirectory(cwd);
	yield* fs.writeFileString(path.join(cwd, "f.txt"), "f\n");
	return { root, cwd };
});

/** Runs every case live and through the double under `options`, returning the labels whose exits differ. */
const compareAll = (wrap: <A, E>(self: Effect.Effect<A, E>) => Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const { root, cwd } = yield* outside;
		const live = yield* Git;
		const double = Git.makeNotARepository();
		const ceiling = Git.withRunOptions({
			...GitFixture.runOptions,
			env: { ...GitFixture.runOptions.env, HOME: root, XDG_CONFIG_HOME: root, GIT_CEILING_DIRECTORIES: root },
		});
		const mismatches: Array<string> = [];
		for (const [label, call] of Object.entries(CASES)) {
			const fromLive = comparable(yield* Effect.exit(ceiling(wrap(call(live, cwd, root)))));
			const fromDouble = comparable(yield* Effect.exit(ceiling(wrap(call(double, cwd, root)))));
			if ("defect" in fromLive) mismatches.push(`${label}: live died: ${fromLive.defect}`);
			try {
				assert.deepStrictEqual(fromDouble, fromLive);
			} catch {
				mismatches.push(`${label}: double ${JSON.stringify(fromDouble)} live ${JSON.stringify(fromLive)}`);
			}
		}
		return mismatches;
	}).pipe(Effect.provide(LiveLayer));

describe("Git.makeNotARepository against Git.layer outside a repository", () => {
	it.effect("every covered call exits as the live layer's does, error fields included", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* compareAll((self) => self), []);
		}),
	);

	it.effect("and under untrusted mode, where the argv the live member builds can change", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* compareAll(Git.withRunOptions({ untrusted: true })), []);
		}),
	);

	it.effect("every member is either covered here or listed as dying", () =>
		Effect.sync(() => {
			const covered = new Set(Object.keys(CASES).map((label) => label.split(" ")[0]));
			const dying = new Set<string>(DYING);
			const members = Object.keys(Git.makeNotARepository());
			assert.isAbove(members.length, 90);
			for (const member of members) {
				assert.isTrue(covered.has(member) !== dying.has(member), `${member}: covered by a case or dying, not both`);
			}
		}),
	);
});
