import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeasonSummary, TitleView } from '../core/types.ts';

const put = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('#lib/core/api.ts', () => ({ api: { put: (...a: unknown[]) => put(...a) } }));
const { followTicks, keepWholeShow, nextShowKeep, ticksKey, ticksMoved } = await import('./show-keep.ts');

const se = (number: number, keep: boolean, kept: number, episodes = 10): SeasonSummary => ({ number, name: '', keep_up_to_date: keep, kept, episodes, aired: episodes, in_library: 0, missing: 0, not_out_yet: 0, better_wanted: 0 });
const show = (keep: boolean, seasons: SeasonSummary[]): TitleView =>
	({ id: 7, kind: 'show', name: 'S', keep_up_to_date: keep, slots: [], versions: [], artwork: [], show: { seasons, episodes: 0, missing: 0, not_out_yet: 0, in_library: 0, better_wanted: 0, status: 'running', details_source: '', episode_order: '', new_seasons: '' } }) as unknown as TitleView;
const calls = () => put.mock.calls.map((c) => [c[0], c[1]]);

beforeEach(() => put.mockClear());

describe('the show switch (HolyArrsDev)', () => {
	it('Fully kept ticks every season after the specials and keeps new seasons', async () => {
		await keepWholeShow(show(false, [se(0, false, 0), se(1, false, 0), se(2, true, 4), se(3, true, 10)]), true);
		expect(calls()).toEqual([
			['/titles/7', { keep_up_to_date: true, new_seasons: 'all', season_choice: 'all' }],
			['/titles/7/seasons/1', { keep_up_to_date: true }],
			['/titles/7/seasons/2', { keep_up_to_date: true }]
		]);
	});
	it('Not kept unticks every season, the specials too, then switches off', async () => {
		await keepWholeShow(show(true, [se(0, true, 3), se(1, true, 10), se(2, false, 0)]), false);
		expect(calls()).toEqual([
			['/titles/7/seasons/0', { keep_up_to_date: false }],
			['/titles/7/seasons/1', { keep_up_to_date: false }],
			['/titles/7', { keep_up_to_date: false, new_seasons: 'none', season_choice: 'none' }]
		]);
	});
	it('goes to Fully kept from Not or Partly kept, and to Not kept from Fully kept', () => {
		expect(nextShowKeep(show(false, [se(1, false, 0)]))).toBe(true);
		expect(nextShowKeep(show(true, [se(1, true, 4)]))).toBe(true);
		expect(nextShowKeep(show(true, [se(1, true, 10)]))).toBe(false);
	});
	it('follows the ticks: on once anything is ticked, off once nothing is', async () => {
		expect(await followTicks(show(false, [se(1, true, 1)]))).toBe(true);
		expect(await followTicks(show(true, [se(1, false, 0)]))).toBe(true);
		expect(await followTicks(show(true, [se(1, true, 2)]))).toBe(false);
		expect(await followTicks(show(false, [se(1, false, 0)]))).toBe(false);
		expect(calls()).toEqual([
			['/titles/7', { keep_up_to_date: true }],
			['/titles/7', { keep_up_to_date: false, new_seasons: 'none', season_choice: 'none' }]
		]);
	});
});

describe('loaded episode ticks', () => {
	it('notice a change to the same show, not the first load or another show', () => {
		const before = ticksKey(show(false, [se(1, false, 0), se(2, false, 0)]));
		const after = ticksKey(show(true, [se(1, true, 10), se(2, true, 10)]));
		expect(ticksMoved(after, before)).toBe(true);
		expect(ticksMoved(before, before)).toBe(false);
		expect(ticksMoved(after, '')).toBe(false);
		const other = ticksKey({ ...show(true, [se(1, true, 10)]), id: 8 } as TitleView);
		expect(ticksMoved(other, after)).toBe(false);
		// One episode ticked changes it too.
		expect(ticksMoved(ticksKey(show(true, [se(1, true, 3)])), ticksKey(show(true, [se(1, true, 2)])))).toBe(true);
	});
});

describe('the show page uses it', () => {
	const lib = readFileSync(new URL('../discover/TitleLibrary.svelte', import.meta.url), 'utf8');
	it('draws a season tickbox as on, a dash, or off, and ticks a whole season unless it is full', () => {
		expect(lib).toMatch(/class:on=\{seasonLook\(se\) === 'on'\} class:part=\{seasonLook\(se\) === 'part'\}/);
		expect(lib).toMatch(/onclick=\{\(\) => keepSeason\(o\.id, se\.number, seasonLook\(se\) !== 'on'\)\}><Icon name=\{seasonLook\(se\) === 'part' \? 'dash' : 'check'\}/);
	});
	it('reloads the episodes already shown when the ticks change (the main switch, the ⋯ menu)', () => {
		expect(lib).toMatch(/\$effect\(\(\) => \{ const now = ticksKey\(owned\), was = ticks; ticks = now; if \(owned && ticksMoved\(now, was\)\) for \(const n of Object\.keys\(seasonEps\)\) void loadSeason\(owned\.id, Number\(n\)\); \}\);/);
	});
	it('brings the switch in line after a season, an episode or a season choice', () => {
		expect(lib.match(/if \(own\.owned && \(await followTicks\(own\.owned\)\)\) await own\.loadOwned/g)?.length).toBe(3);
		expect(lib).toMatch(/class="lib-switch" class:on=\{keepLook\(o\) === 'on'\} class:part=\{keepLook\(o\) === 'part'\}/);
	});
	it('switches a whole show from its own page, the ⋯ menu and the Library', () => {
		expect(readFileSync(new URL('../discover/title-owned.svelte.ts', import.meta.url), 'utf8')).toMatch(/o\.kind === 'show'\) \{[\s\S]*?await keepWholeShow\(o, nextShowKeep\(o\)\);/);
		expect(readFileSync(new URL('../../routes/library/+page.svelte', import.meta.url), 'utf8')).toMatch(/t\?\.kind === 'show' \? keepWholeShow\(t, keep\)/);
	});
});
