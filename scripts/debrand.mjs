#!/usr/bin/env node
// Converts a Scramjet build (core + controller + utils) into the debranded
// _sjx/ layout served by the website under /sjp/.
//
// Usage:
//   node scripts/debrand.mjs [--core <dir|tgz>] [--controller <dir|tgz>] [--utils <dir|tgz>] [--out <dir>]
//
// Each source may be a package directory (containing dist/), a dist/ directory
// itself, or an npm .tgz. Omitted sources fall back to node_modules. Only the
// targets whose source is found are written, so you can update one at a time.
//
// The rename is a case-preserving, same-length swap of "scram" -> "kworp"
// (so $scramjet -> $kworpjet, ScramjetClient -> KworpjetClient, $scramerr ->
// $kworperr, ...). Same length means it is safe to apply to the .wasm bytes.
// The trailing //# sourceMappingURL comment is dropped since maps aren't shipped.

import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// source dist file -> output path (relative to --out)
const TARGETS = {
	core: {
		pkg: "@mercuryworkshop/scramjet",
		files: { "scramjet.js": "a/core.js", "scramjet.wasm": "a/core.wasm" },
	},
	controller: {
		pkg: "@mercuryworkshop/scramjet-controller",
		files: {
			"controller.api.js": "b/cont.api.js",
			"controller.inject.js": "b/cont.inject.js",
			"controller.sw.js": "b/cont.sw.js",
		},
	},
	utils: {
		pkg: "@mercuryworkshop/scramjet-utils",
		files: { "scramjet-utils.js": "c/util.js" },
	},
};

const RENAMES = [
	["scram", "kworp"],
	["Scram", "Kworp"],
	["SCRAM", "KWORP"],
];

function parseArgs(argv) {
	const args = { out: join(root, "_sjx") };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		const key = a.replace(/^--/, "");
		if (a === "-h" || a === "--help") {
			console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 15).join("\n").replace(/^\/\/ ?/gm, ""));
			process.exit(0);
		}
		if (!["core", "controller", "utils", "out"].includes(key) || argv[i + 1] === undefined)
			throw new Error(`bad argument: ${a}`);
		args[key] = resolve(argv[++i]);
	}
	return args;
}

const tmpDirs = [];
function resolveDist(name, given) {
	let base = given;
	if (!base) {
		try {
			const req = createRequire(join(root, "package.json"));
			base = dirname(req.resolve(`${TARGETS[name].pkg}/package.json`));
		} catch {
			return null;
		}
	}
	if (!existsSync(base)) throw new Error(`${name}: ${base} does not exist`);
	if (statSync(base).isFile()) {
		const dir = mkdtempSync(join(tmpdir(), "debrand-"));
		tmpDirs.push(dir);
		execFileSync("tar", ["xzf", base, "-C", dir]);
		base = join(dir, "package");
	}
	for (const cand of [join(base, "dist"), base]) {
		if (Object.keys(TARGETS[name].files).every((f) => existsSync(join(cand, f)))) return cand;
	}
	throw new Error(`${name}: expected ${Object.keys(TARGETS[name].files).join(", ")} in ${base}[/dist]`);
}

function debrandBytes(buf) {
	// latin1 maps bytes 1:1, so this works for both text and wasm
	let s = buf.toString("latin1");
	for (const [from, to] of RENAMES) s = s.split(from).join(to);
	const out = Buffer.from(s, "latin1");
	if (out.length !== buf.length) throw new Error("rename changed length");
	return out;
}

function stripSourceMap(buf) {
	return Buffer.from(
		buf.toString("latin1").replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, "\n"),
		"latin1"
	);
}

function version(dist) {
	try {
		return JSON.parse(readFileSync(join(dist, "..", "package.json"), "utf8")).version;
	} catch {
		return "?";
	}
}

const args = parseArgs(process.argv.slice(2));
let wrote = 0;
try {
	for (const name of Object.keys(TARGETS)) {
		const dist = resolveDist(name, args[name]);
		if (!dist) {
			console.log(`skip ${name}: not given and not in node_modules`);
			continue;
		}
		console.log(`${name} ${version(dist)} <- ${dist}`);
		for (const [src, dest] of Object.entries(TARGETS[name].files)) {
			let buf = debrandBytes(readFileSync(join(dist, src)));
			if (!src.endsWith(".wasm")) buf = stripSourceMap(buf);
			const left = buf.toString("latin1").match(/scram/gi);
			if (left) throw new Error(`${src}: ${left.length} brand tokens left after rename`);
			const outPath = join(args.out, dest);
			mkdirSync(dirname(outPath), { recursive: true });
			writeFileSync(outPath, buf);
			console.log(`  ${src} -> ${dest} (${buf.length} bytes)`);
			wrote++;
		}
	}
} finally {
	for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
}
if (!wrote) {
	console.error("nothing written");
	process.exit(1);
}
