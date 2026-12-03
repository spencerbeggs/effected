// A hook-shaped process: stdout carries exactly one JSON answer. With `--no-divert` it is the control that shows the
// stray writes do reach stdout when nothing diverts them.
import { StdoutDivert } from "../../src/node.js";

const divert = !process.argv.includes("--no-divert");
const payload = divert
	? StdoutDivert.install(process, { to: process.stderr }).original
	: { write: (chunk: string) => process.stdout.write(chunk) };

const { answer } = await import("./chatty-program.mts");
payload.write(`${JSON.stringify(answer())}\n`);
