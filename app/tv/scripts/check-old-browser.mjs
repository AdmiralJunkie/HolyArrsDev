// Fails the TV build when its files use anything Chromium 79 (webOS 6) lacks.
// The build lowers syntax for Chromium 79; this reads what came out, so a
// dependency or a missed setting can't ship a script that stops on the TV.
//
// Checked:
// - script syntax newer than Chromium 79: ?. and ??, logical assignment,
//   private methods, static blocks, and top-level await;
// - script features Chromium 79 lacks, by name (see API below);
// - style features Chromium 79 lacks (see CSS below).
//
// Usage: node scripts/check-old-browser.mjs dist
import { parse } from 'acorn';
import { simple } from 'acorn-walk';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Script features newer than Chromium 79, with the version that added them.
// A name listed in OK for a file is used there only after checking it exists.
const API = [
	[/\bstructuredClone\s*\(/, 'structuredClone (98)'],
	[/\.at\(-?\d/, 'Array/String .at() (92)'],
	[/\bObject\.hasOwn\b/, 'Object.hasOwn (93)'],
	[/\.replaceAll\(/, 'String replaceAll (85)'],
	[/\bnew WeakRef\b/, 'WeakRef (84)'],
	[/\bnew FinalizationRegistry\b/, 'FinalizationRegistry (84)'],
	[/\bPromise\.any\b/, 'Promise.any (85)'],
	[/\.findLast(Index)?\(/, 'findLast (97)'],
	[/\.(toSorted|toReversed|toSpliced)\(/, 'change-array-by-copy (110)'],
	[/\bAbortSignal\.(timeout|any)\b/, 'AbortSignal.timeout/any (103)'],
	[/\bArray\.fromAsync\b/, 'Array.fromAsync (121)'],
	[/\bObject\.groupBy\b|\bMap\.groupBy\b/, 'groupBy (117)'],
	[/\bPromise\.withResolvers\b/, 'Promise.withResolvers (119)'],
	[/\bcrypto\.randomUUID\b/, 'crypto.randomUUID (92)'],
	[/\.replaceChildren\(/, 'replaceChildren (86)'],
	[/\bIntl\.Segmenter\b/, 'Intl.Segmenter (87)'],
	[/\bIntl\.DisplayNames\b/, 'Intl.DisplayNames (81)'],
	[/\.requestVideoFrameCallback\(/, 'requestVideoFrameCallback (83)']
];

// Features src/polyfills.ts adds, so their use anywhere is fine.
const POLYFILLED = new Set(['String replaceAll (85)', 'Array/String .at() (92)', 'Object.hasOwn (93)', 'replaceChildren (86)']);

// Allowed uses, by file name: code that checks the feature exists first.
const OK = [
	// hls.js asks for crypto.randomUUID inside try, with a fallback.
	['hls-', 'crypto.randomUUID (92)']
];

// Style features newer than Chromium 79.
const CSS = [
	[/(^|[;{\s])(row-|column-)?gap\s*:/, 'gap (flex gap needs 84; use margins)'],
	[/:is\(|:where\(/, ':is()/:where() (88)'],
	[/:has\(/, ':has() (105)'],
	[/color-mix\(/, 'color-mix() (111)'],
	[/@container|container-type|\d(cqi|cqw|cqh|cqb|cqmin|cqmax)\b/, 'container queries (105)'],
	[/aspect-ratio\s*:/, 'aspect-ratio (88)'],
	[/(^|[;{\s])inset\s*:/, 'inset (87)'],
	[/\d(dvh|svh|lvh|dvw|svw|lvw)\b/, 'dynamic viewport units (108)'],
	[/@layer\b/, '@layer (99)'],
	[/&[\s.:#[>+~]/, 'style nesting (112)'],
	[/\boklch\(|\boklab\(|\blch\(|\blab\(/, 'new colour functions (111)'],
	[/text-wrap\s*:/, 'text-wrap (114)'],
	[/accent-color\s*:/, 'accent-color (93)'],
	// Not newer, but wrong on webOS: the video sits on its own layer behind the page, so a blur over it finds only the
	// page's transparent hole and draws a black box that ignores rounded corners.
	[/backdrop-filter\s*:/, 'backdrop-filter (blurs to a black box over webOS video)']
];

const files = [];
(function walk(dir) {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) walk(p);
		else files.push(p);
	}
})(process.argv[2] ?? 'dist');

const problems = [];
const note = (file, what) => problems.push(`${file}: ${what}`);

for (const file of files) {
	const text = readFileSync(file, 'utf8');
	if (file.endsWith('.js')) {
		let ast;
		try {
			ast = parse(text, { ecmaVersion: 2022, sourceType: 'module', allowAwaitOutsideFunction: false });
		} catch (e) {
			note(file, `does not parse as ES2022: ${e.message}`);
			continue;
		}
		simple(ast, {
			ChainExpression: () => note(file, 'optional chaining ?. (80)'),
			LogicalExpression: (n) => n.operator === '??' && note(file, 'nullish ?? (80)'),
			AssignmentExpression: (n) => ['??=', '||=', '&&='].includes(n.operator) && note(file, `logical assignment ${n.operator} (85)`),
			MethodDefinition: (n) => n.key.type === 'PrivateIdentifier' && note(file, 'private method (84)'),
			StaticBlock: () => note(file, 'class static block (94)'),
			BinaryExpression: (n) => n.operator === 'in' && n.left.type === 'PrivateIdentifier' && note(file, '#field in obj (91)'),
			AwaitExpression: () => {}
		});
		for (const n of ast.body) {
			if (n.type === 'ExpressionStatement' && n.expression.type === 'AwaitExpression') note(file, 'top-level await (89)');
		}
		for (const [re, what] of API) {
			if (re.test(text) && !POLYFILLED.has(what) && !OK.some(([f, w]) => file.includes(f) && w === what)) note(file, what);
		}
	} else if (file.endsWith('.css')) {
		for (const [re, what] of CSS) if (re.test(text)) note(file, what);
	}
}

const unique = [...new Set(problems)];
if (unique.length) {
	console.error(`Chromium 79 check: ${unique.length} problem(s)\n  ${unique.join('\n  ')}`);
	process.exit(1);
}
console.log(`Chromium 79 check: ${files.length} files, nothing newer than Chromium 79.`);
