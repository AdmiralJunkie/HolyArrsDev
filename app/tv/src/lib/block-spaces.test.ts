import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Svelte 5 drops a bare space at the start or end of an {#if} or {:else} block, so joined text runs together
// ("12:34· Intro"). Write the space as an expression, {' · '}, which Svelte keeps. The web app's own test for this
// (header-separator.test.ts) only reads app/frontend.
const EDGE = /\{(#if|:else)[^}]*\} +[^\s{]|[^\s>}] +\{(\/if|:else)/;

describe('block-edge spaces', () => {
	it('finds a bare space at a block edge, and not one written as an expression', () => {
		expect(EDGE.test('{clock}{#if mark} · {words}{/if}')).toBe(true);
		expect(EDGE.test("{clock}{#if mark}{' · '}{words}{/if}")).toBe(false);
	});

	it('no TV screen writes text with a bare space at a block edge', () => {
		const src = fileURLToPath(new URL('..', import.meta.url));
		const bad: string[] = [];
		const walk = (dir: string) => {
			for (const e of readdirSync(dir, { withFileTypes: true })) {
				const p = `${dir.replace(/\/$/, '')}/${e.name}`;
				if (e.isDirectory()) walk(p);
				else if (e.name.endsWith('.svelte')) {
					readFileSync(p, 'utf8')
						.split('\n')
						.forEach((line, i) => EDGE.test(line) && bad.push(`${p.slice(src.length)}:${i + 1}`));
				}
			}
		};
		walk(src);
		expect(bad).toEqual([]);
	});
});
