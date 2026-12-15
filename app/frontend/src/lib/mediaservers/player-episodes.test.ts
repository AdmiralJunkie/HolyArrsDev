import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Episode } from './player-api.ts';
import { progress, rowState, sameEpisode, seasonEpisodes, seasonsOf } from './player-episodes.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const M = 600_000_000; // a minute in ticks
const ep = (season: number, episode: number, o: Partial<Episode> = {}): Episode => ({ season, episode, last: episode, name: '', resume_ticks: 0, runtime_ticks: 45 * M, played: false, ...o });

// HolyArrsDev: the player's Episodes panel (F3).
describe('player episodes panel', () => {
	const eps = [ep(2, 2), ep(0, 1), ep(1, 1, { played: true }), ep(2, 1, { played: true }), ep(1, 2, { played: true }), ep(10, 1)];

	it('lists the seasons in order with specials last, and how much of each is watched', () => {
		expect(seasonsOf(eps).map((s) => [s.season, s.count, s.watched, s.first.episode])).toEqual([
			[1, 2, 2, 1],
			[2, 2, 1, 1],
			[10, 1, 0, 1],
			[0, 1, 0, 1]
		]);
		expect(seasonEpisodes(eps, 2).map((e) => e.episode)).toEqual([1, 2]);
	});

	it('says watched, the minutes left of one stopped part way, or its length', () => {
		expect(rowState(ep(1, 1, { played: true }))).toEqual({ kind: 'watched' });
		expect(rowState(ep(1, 1, { resume_ticks: 15 * M }))).toEqual({ kind: 'left', minutes: 30 });
		expect(rowState(ep(1, 1))).toEqual({ kind: 'length', minutes: 45 });
		expect(rowState(ep(1, 1, { runtime_ticks: 0 }))).toEqual({ kind: 'none' });
		expect(progress(ep(1, 1, { resume_ticks: 15 * M }))).toBeCloseTo(1 / 3);
		expect(progress(ep(1, 1, { played: true, resume_ticks: 15 * M }))).toBe(0);
	});

	it('knows the episode playing, inside a double episode too', () => {
		expect(sameEpisode({ season: 1, episode: 2 }, ep(1, 1, { last: 2 }))).toBe(true);
		expect(sameEpisode({ season: 1, episode: 3 }, ep(1, 1, { last: 2 }))).toBe(false);
		expect(sameEpisode(null, ep(1, 1))).toBe(false);
	});

	it('opens from the dock and the end screen, for shows, and plays on the same server', () => {
		const d = read('./PlayerDock.svelte');
		const order = ['player-mute', 'player-episodes-button', 'player-pip', 'player-full'].map((id) => d.indexOf(id));
		expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]))).toBe(true);
		const p = read('./Player.svelte');
		expect(p).toMatch(/onepisodes=\{nowEp \? openEpisodes : undefined\}/);
		expect(p).toMatch(/<PlayerEpisodes titleId=\{player\.open\.titleId\} server=\{playingOn\} now=\{nowEp\} \{art\} onplay=\{playEpisode\} onclose=\{closeEpisodes\} \/>/);
		expect(p).toMatch(/player\.open = \{ \.\.\.open, server: open\.server \?\? playingOn, episode: \{ season: e\.season, episode: e\.episode \} \};/);
		expect(p).toMatch(/@media \(min-width: 641px\) \{ \.side \.dock-wrap \{ --side: 392px; \} \}/);
		// The dock eases with the panel both ways: its width and middle follow --side.
		expect(p).toMatch(/@property --side \{ syntax: '<length>'; inherits: true; initial-value: 0px; \}/);
		expect(read('./PlayerDock.svelte')).toMatch(/--w: min\(1000px, calc\(100cqw - 32px - var\(--side, 0px\)\)\); [^}]*left: calc\(50% - var\(--side, 0px\) \/ 2\);/);
		expect(read('./PlayerEndScreen.svelte')).toMatch(/data-testid="player-end-episodes"/);
		expect(read('./player-api.ts')).toMatch(/\/player\/titles\/\$\{titleId\}\?episodes=1\$\{server \? `&server=\$\{server\}` : ''\}/);
	});

	it('uses the HolyArrs scroll bar', () => {
		expect(read('./PlayerEpisodes.svelte')).toMatch(/\.list::-webkit-scrollbar-thumb \{ border: 3px solid transparent; border-radius: 12px;/);
	});
});

describe('the dock beside a panel on a narrower screen', () => {
	it('takes two rows when one has no room', () => {
		const d = readFileSync(new URL('./PlayerDock.svelte', import.meta.url), 'utf8');
		expect(d).toMatch(/const tight = \$derived\(vw > 640 && Math\.min\(1000, vw - 32 - PANEL_W\) < \(onepisodes \? 740 : 700\) && \(episodesOpen \|\| !!panel\)\);/);
		expect(d).toMatch(/\.dockbox\.tight \{ --dock-h: 118px; \}/);
		expect(d).toMatch(/\.tight \.seekbar \{ order: 1; flex: 0 0 100%;/);
		// Picture in picture fits in the two rows; only Volume stays out.
		expect(d).toMatch(/\.tight \.vol \{ display: none; \}/);
		expect(d).not.toMatch(/\.tight \.pip/);
		expect(readFileSync(new URL('./PlayerSubtitles.svelte', import.meta.url), 'utf8')).toMatch(/:global\(\[data-holyarrs-player\]:has\(\[data-dock-tight\]\)\) \.subs\.lifted \{ bottom: calc\(env\(safe-area-inset-bottom, 0px\) \+ 156px\); \}/);
	});
});

describe('closing the panel from two rows (V2, Glide)', () => {
	it('records where each control was, then glides it to its one-row place while the frame eases', () => {
		const d = readFileSync(new URL('./PlayerDock.svelte', import.meta.url), 'utf8');
		expect(d).toMatch(/\$effect\.pre\(\(\) => \{\s*const now = tight;\s*if \(wasTight && !now && rowEl/);
		expect(d).toMatch(/el\.animate\(\[\{ transform: `translate\(\$\{a\.left - b\.left\}px, \$\{a\.top - b\.top\}px\) scaleX\(\$\{sx\}\)`/);
		expect(d).toMatch(/\.gliding \.row \{ width: calc\(var\(--w-full\) - 2px\); \}/);
		expect(d).toMatch(/\.dock\.sliding \{ transition: height 0\.6s var\(--ease\), border-radius 0\.6s var\(--ease\); \}/);
		// Never the video: only the dock's own controls are animated.
		expect(d).toMatch(/rowEl\.querySelectorAll<HTMLElement>\('\.b, \.seekbar, \.time'\)/);
	});
});
