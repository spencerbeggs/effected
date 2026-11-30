#!/usr/bin/env node
// check-skill-links.mjs — every relative Markdown link in the plugin's skills and agents resolves, anchor included.
//
// pluginfinity build fails on a pluginfinity:// link or a token that does not resolve. It does not check a relative
// Markdown link or an anchor, and a skill restructure moves hundreds of them, so this script does.
//
// Usage: node plugin/scripts/check-skill-links.mjs [--root DIR]    (DIR defaults to the plugin directory)
// Exit: 0 clean, 1 a broken link or anchor (each printed as file:line: target).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ri = process.argv.indexOf("--root");
const root =
	ri >= 0 ? path.resolve(process.argv[ri + 1]) : path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const walk = (dir) =>
	fs.existsSync(dir)
		? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
				const p = path.join(dir, e.name);
				return e.isDirectory() ? walk(p) : p.endsWith(".md") ? [p] : [];
			})
		: [];
const files = [...walk(path.join(root, "skills")), ...walk(path.join(root, "agents"))];

// GitHub's heading slug: lowercase, drop punctuation except hyphens and spaces, spaces to hyphens.
const slug = (h) =>
	h
		.trim()
		.toLowerCase()
		.replace(/<[^>]+>/g, "")
		.replace(/[^\p{L}\p{N}\s_-]/gu, "")
		.replace(/\s/g, "-");
const anchorCache = new Map();
const anchors = (file) => {
	if (!anchorCache.has(file)) {
		const seen = new Map();
		const set = new Set();
		let fence = false;
		for (const line of fs.readFileSync(file, "utf8").split("\n")) {
			if (/^```/.test(line)) fence = !fence;
			if (fence) continue;
			const m = line.match(/^#{1,6}\s+(.*?)\s*#*\s*$/);
			if (!m) continue;
			const base = slug(m[1]);
			const n = seen.get(base) ?? 0;
			seen.set(base, n + 1);
			set.add(n ? `${base}-${n}` : base);
		}
		anchorCache.set(file, set);
	}
	return anchorCache.get(file);
};

let broken = 0;
for (const file of files) {
	let fence = false;
	fs.readFileSync(file, "utf8")
		.split("\n")
		.forEach((line, i) => {
			if (/^```/.test(line)) fence = !fence;
			if (fence) return;
			const text = line.replace(/`[^`]*`/g, "");
			for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
				const target = m[1];
				if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("{{") || target.includes("|")) continue;
				const [p, hash] = target.split("#");
				const dest = p === "" ? file : path.resolve(path.dirname(file), p);
				let bad = !fs.existsSync(dest);
				if (!bad && hash && dest.endsWith(".md") && !anchors(dest).has(hash)) bad = true;
				if (bad) {
					broken++;
					console.log(`${path.relative(root, file)}:${i + 1}: ${target}`);
				}
			}
		});
}
if (broken) {
	console.error(`${broken} broken relative link(s) or anchor(s)`);
	process.exit(1);
}
