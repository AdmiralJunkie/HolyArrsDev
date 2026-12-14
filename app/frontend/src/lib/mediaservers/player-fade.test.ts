import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FADE_MS, HOLD_MS } from './player-fade.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const player = read('./Player.svelte');
const fade = read('./player-fade.ts');

describe('the player fades in and out', () => {
	it('fades the whole player in as it opens, in a quarter of a second', () => {
		expect(player).toMatch(/\.player \{[^}]*animation: player-in 0\.25s ease-out; \}/);
		expect(player).toMatch(/@keyframes player-in \{ from \{ opacity: 0; \} \}/);
		expect(FADE_MS).toBe(250);
		expect(HOLD_MS).toBe(500);
	});
	it('closes at once, with black fading away over the page instead of the video', () => {
		expect(player).toMatch(/finish\(\);\s*if \(!player\.open\) fadeAway\(\);/);
		expect(fade).toMatch(/layer\.animate\(\[\{ opacity: 1 \}, \{ opacity: 0 \}\], \{ duration: FADE_MS, delay: HOLD_MS,/);
		expect(fade).not.toMatch(/querySelector\('video'\)/);
		expect(player).not.toMatch(/\.video \{[^}]*(transform|transition|filter|opacity|animation)/);
	});
	it('no longer grows out of the card it was opened from', () => {
		expect(player).not.toMatch(/player-open|listenForLaunch|class:opening/);
	});
});
