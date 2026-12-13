import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EASE, GROW_MS, onScreen } from './player-open.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const open = read('./player-open.ts');
const player = read('./Player.svelte');

describe('the player grows out of what launched it (T1)', () => {
	it('takes the approved timing and easing', () => {
		expect(GROW_MS).toBe(420);
		expect(EASE).toBe('cubic-bezier(.2, .8, .2, 1)');
	});
	it('shrinks back only into a card still on screen', () => {
		const view = { width: 1000, height: 800 };
		expect(onScreen({ left: 100, top: 100, width: 200, height: 300 }, view)).toBe(true);
		expect(onScreen({ left: 900, top: 100, width: 200, height: 300 }, view)).toBe(false);
		expect(onScreen({ left: 100, top: -400, width: 200, height: 300 }, view)).toBe(false);
		expect(onScreen({ left: 0, top: 0, width: 0, height: 0 }, view)).toBe(false);
	});
	it('animates a stand-in, never the video', () => {
		expect(open).toMatch(/const g = standIn\(picture, boxOf\(source\), radius\);/);
		expect(open).not.toMatch(/querySelector\('video'\)/);
		expect(player).toMatch(/\.opening \{ opacity: 0; \}/);
		expect(player).not.toMatch(/\.video \{[^}]*(transform|transition|filter)/);
	});
	it('grows when the player opens and shrinks when it closes, not between episodes', () => {
		expect(player).toMatch(/if \(grow\(\)\) \{\s*opening = true;\s*setTimeout\(\(\) => \(opening = false\), GROW_MS\);/);
		expect(player).toMatch(/finish\(\);\s*if \(!player\.open\) shrink\(\);/);
		expect(open).toMatch(/if \(opened \|\| typeof document === 'undefined'\) return false;/);
	});
	it('only fades with reduced motion asked for', () => {
		expect(open).toMatch(/if \(!source \|\| reduced\(\)\) return false;/);
		expect(open).toMatch(/matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
	});
});
