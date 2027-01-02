// A program that imports each specifier named on its command line, as Node resolves it for a consumer, and prints
// what each answered: its export names, or the code of the error that refused it.
const answers = {};
for (const specifier of process.argv.slice(2)) {
	try {
		answers[specifier] = { exports: Object.keys(await import(specifier)).length };
	} catch (error) {
		answers[specifier] = { refused: error.code };
	}
}
process.stdout.write(JSON.stringify(answers));
