// A program module that prints at top level, as a dependency might, and leaves a timer behind that prints after the
// payload was written.
console.log("stray: top-level console.log");
process.stdout.write("stray: top-level process.stdout.write\n");
setTimeout(() => {
	console.log("stray: late timer");
}, 20);

export const answer = (): { readonly decision: string } => ({ decision: "allow" });
