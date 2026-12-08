import { describe, expect, test } from 'vitest';
import type { Episode } from '../lib/playback.ts';
import { progress, rowLine, sameEpisode, seasonEpisodes, seasonsOf } from './episodes.ts';

const ep = (season: number, episode: number, o: Partial<Episode> = {}): Episode => ({ season, episode, last: episode, name: '', resume_ticks: 0, runtime_ticks: 0, played: false, ...o });

describe('episodes panel', () => {
	test('seasons in order, specials last, with watched counts', () => {
		const s = seasonsOf([ep(0, 1), ep(2, 2), ep(1, 2, { played: true }), ep(1, 1, { played: true }), ep(2, 1)]);
		expect(s.map((x) => x.season)).toEqual([1, 2, 0]);
		expect(s[0]).toMatchObject({ count: 2, watched: 2 });
		expect(s[1].first.episode).toBe(1);
	});
	test('a season in episode order', () => {
		expect(seasonEpisodes([ep(1, 3), ep(2, 1), ep(1, 1)], 1).map((e) => e.episode)).toEqual([1, 3]);
	});
	test('row lines', () => {
		expect(rowLine(ep(1, 1, { played: true }))).toBe('Watched');
		expect(rowLine(ep(1, 1, { resume_ticks: 600000000 * 10, runtime_ticks: 600000000 * 45 }))).toBe('35 min left');
		expect(rowLine(ep(1, 1, { runtime_ticks: 600000000 * 45 }))).toBe('45 min');
		expect(rowLine(ep(1, 1))).toBe('');
		expect(progress(ep(1, 1, { resume_ticks: 1, runtime_ticks: 4 }))).toBe(0.25);
	});
	test('a double episode holds its second', () => {
		expect(sameEpisode({ season: 1, episode: 2 }, ep(1, 1, { last: 2 }))).toBe(true);
		expect(sameEpisode({ season: 1, episode: 3 }, ep(1, 1, { last: 2 }))).toBe(false);
	});
});
