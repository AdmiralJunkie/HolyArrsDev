import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bufferedTo, controlKey, fmt, fraction, savedVolume, saveVolume, stepVolume } from './player-controls.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// HolyArrsDev: the player's own controls (design B, the Floating dock).
describe('player controls', () => {
	it('words seconds as a clock', () => {
		expect(fmt(0)).toBe('0:00');
		expect(fmt(962.4)).toBe('16:02');
		expect(fmt(3725)).toBe('1:02:05');
		expect(fmt(Number.NaN)).toBe('0:00');
	});
	it('finds how far the video has loaded from where it is', () => {
		const ranges = (r: [number, number][]) => ({ length: r.length, start: (i: number) => r[i][0], end: (i: number) => r[i][1] });
		expect(bufferedTo(ranges([[0, 30], [100, 160]]), 12)).toBe(30);
		expect(bufferedTo(ranges([[0, 30], [100, 160]]), 120)).toBe(160);
		// A seek ahead of anything loaded: nothing ahead yet.
		expect(bufferedTo(ranges([[0, 30]]), 50)).toBe(50);
		expect(bufferedTo(null, 7)).toBe(7);
	});
	it('places a pointer along the bar, kept inside it', () => {
		expect(fraction(150, 100, 200)).toBe(0.25);
		expect(fraction(50, 100, 200)).toBe(0);
		expect(fraction(400, 100, 200)).toBe(1);
		expect(fraction(150, 100, 0)).toBe(0);
	});
	it('steps the volume between silent and full', () => {
		expect(stepVolume(0.95, 0.1)).toBe(1);
		expect(stepVolume(0.05, -0.1)).toBe(0);
		expect(stepVolume(0.3, 0.1)).toBe(0.4);
	});
	it('keeps the volume I chose, and starts at full with sound', () => {
		const kept = new Map<string, string>();
		const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
		expect(savedVolume(store)).toEqual({ volume: 1, muted: false });
		saveVolume(0.4, true, store);
		expect(savedVolume(store)).toEqual({ volume: 0.4, muted: true });
		kept.set('holyarrsdev.player.volume', '{"volume":7}');
		expect(savedVolume(store)).toEqual({ volume: 1, muted: false });
		expect(savedVolume(null)).toEqual({ volume: 1, muted: false });
	});
	it('maps keys, not while typing, and lets Space press a focused button', () => {
		const el = (tagName: string) => ({ tagName }) as unknown as EventTarget;
		expect(controlKey(' ', el('DIV'))).toBe('toggle');
		expect(controlKey('K', el('DIV'))).toBe('toggle');
		expect(controlKey('ArrowLeft', el('DIV'))).toBe('back');
		expect(controlKey('l', null)).toBe('forward');
		expect(controlKey('m', el('BUTTON'))).toBe('mute');
		expect(controlKey('f', el('DIV'))).toBe('full');
		expect(controlKey(' ', el('BUTTON'))).toBeNull();
		expect(controlKey('k', el('INPUT'))).toBeNull();
		expect(controlKey('x', el('DIV'))).toBeNull();
	});
	it('the player has its own controls, not the browser’s', () => {
		const p = read('./Player.svelte');
		expect(p).not.toMatch(/<video[^>]*\scontrols[\s>]/);
		expect(p).toMatch(/\{#if phase === 'playing'\}\s*<div class="dock-wrap"[^\n]*\n\s*<PlayerDock \{media\} \{root\} \{marks\} [^\n]*\/>/);
		expect(p).toMatch(/\$effect\(\(\) => \{\s*if \(video\) return media\.attach\(video\);/);
		// The small window closes with the player.
		expect(p).toMatch(/media\.leavePip\(\);\s*\/\/[^\n]*\n\s*const ticks = at\(\);/);
		// The dock stays out of the player's centring grid, so the video keeps the middle of the screen.
		expect(p).toMatch(/\.dock-wrap \{ position: absolute; left: 0; right: 0; bottom: 0; height: 0;/);
		// No page scroll bar beside the player (nor in picture in picture, which keeps the player open).
		expect(p).toMatch(/:global\(html:has\(\[data-holyarrs-player\]\)\) \{ overflow: hidden; scrollbar-gutter: auto; \}/);
		expect(p).toMatch(/class="player" data-holyarrs-player/);
		// The controls fade after 3 seconds of playing untouched, never while paused.
		expect(p).toMatch(/if \(media\.playing && !overDock && !episodesOpen && !settings\.open\) awake = false;\s*\}, 3000\);/);
	});
	it('the dock has the design B buttons in order, Picture in picture only where the browser has it', () => {
		const d = read('./PlayerDock.svelte');
		const order = ['player-toggle', 'player-back', 'player-forward', 'player-time', '<PlayerScrub', 'player-left', 'player-mute', 'player-pip', 'player-full'].map((id) => d.indexOf(id));
		expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]))).toBe(true);
		expect(d).toMatch(/\{#if media\.canPip\}/);
		expect(d).toMatch(/background: rgb\(18 18 26 \/ 58%\); backdrop-filter: blur\(18px\)/);
	});
	it('the progress bar seeks once on letting go, and the arrow keys move 10 seconds', () => {
		const s = read('./PlayerScrub.svelte');
		expect(s).toMatch(/function up\(\) \{\s*if \(drag === null\) return;\s*onseek\(drag\);/);
		expect(s).toMatch(/ArrowLeft: -SKIP, ArrowRight: SKIP/);
		expect(s).toMatch(/\.done \{ background: #e5484d; \}/);
	});
});
