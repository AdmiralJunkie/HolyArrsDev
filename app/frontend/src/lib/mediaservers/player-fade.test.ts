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

describe('the still test switch', () => {
	it('turns every fade and animation in the player off, and the black on leaving', () => {
		const p = readFileSync(new URL('./Player.svelte', import.meta.url), 'utf8');
		expect(p).toMatch(/class="player" data-holyarrs-player class:still/);
		expect(p).toMatch(/\.still, \.still :global\(\*\), \.still :global\(\*::before\), \.still :global\(\*::after\) \{ transition: none !important; animation: none !important; \}/);
		expect(readFileSync(new URL('./player-fade.ts', import.meta.url), 'utf8')).toMatch(/if \(typeof document === 'undefined' \|\| stillPlayer\(\)\) return;/);
	});
});

describe('the page under the player', () => {
	it('is hidden while the player is open, and the player shows itself', () => {
		const p = readFileSync(new URL('./Player.svelte', import.meta.url), 'utf8');
		expect(p).toMatch(/:global\(html:has\(\[data-holyarrs-player\]\) body\) \{ visibility: hidden; \}\s*\.player \{ visibility: visible; \}/);
	});
});
