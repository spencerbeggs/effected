// SourceProcess's fixture: proves a `.js` specifier resolves to TypeScript source, and reports what the child saw.
import { shout } from "./helper.js";

const chunks: Array<Buffer> = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
process.stdout.write(`${shout("out")} args=${process.argv.slice(2).join(",")} stdin=${Buffer.concat(chunks).toString()}\n`);
process.stderr.write(`err greeting=${process.env.GREETING ?? "-"} vitest=${process.env.VITEST ?? "-"}\n`);
process.exitCode = 3;
