import { describe, expect, it, vi, beforeEach } from 'vitest';

const get = vi.fn();
vi.mock('#lib/core/api.ts', () => ({ api: { get: (p: string) => get(p) } }));

import { libraryIds, loadAfter, nextPart, pickAfter, similarOf, SIMILAR_MAX, type MovieDetails } from './player-after.ts';

const card = (tmdb: string, o: { in_library?: boolean; title_id?: number } = {}) => ({ tmdb_id: tmdb, kind: 'movie' as const, name: `M${tmdb}`, year: 2020, backdrop: `/b${tmdb}.jpg`, overview: 'o', ...o });
const coll = (...parts: ReturnType<typeof card>[]) => ({ name: 'Harbour Lights Collection', parts });

describe('movie end screen choice', () => {
	it('offers the next part by release order, playable or not', () => {
		const d: MovieDetails = { year: 2024, collection: coll(card('1'), card('2'), card('3', { in_library: true, title_id: 30 })), similar: [card('9', { in_library: true, title_id: 90 })] };
		expect(nextPart(d, '2')?.tmdb_id).toBe('3');
		expect(nextPart(d, '3')).toBeNull();
		expect(nextPart(d, '7')).toBeNull();
		const play = pickAfter(d, '2', new Set([30]));
		expect(play).toMatchObject({ mode: 'next', year: 2024, collection: 'Harbour Lights Collection', item: { tmdb: '3', titleId: 30, inLibrary: true, playable: true } });
		const go = pickAfter(d, '1', new Set([30]));
		expect(go).toMatchObject({ mode: 'next', item: { tmdb: '2', inLibrary: false, playable: false } });
		expect(go.item?.titleId).toBeUndefined();
	});

	it('else a similar movie, one I can play here first', () => {
		const d: MovieDetails = { similar: [card('5'), card('6', { in_library: true, title_id: 60 }), card('7', { in_library: true, title_id: 70 })] };
		expect(pickAfter(d, '1', new Set([70])).item).toMatchObject({ tmdb: '7', playable: true });
		expect(pickAfter(d, '1', new Set()).item).toMatchObject({ tmdb: '5', playable: false, inLibrary: false });
		// The last part of a collection looks for similar movies too.
		expect(pickAfter({ ...d, collection: coll(card('0'), card('1')) }, '1', new Set([60])).item).toMatchObject({ tmdb: '6' });
	});

	it('nothing to offer: no details (metadata off), or no next part and no similar', () => {
		expect(pickAfter(null, '1', new Set())).toEqual({ tmdb: '1', mode: 'none' });
		expect(pickAfter({ year: 2001, similar: [card('1')] }, '1', new Set())).toEqual({ tmdb: '1', year: 2001, mode: 'none' });
	});

	it('asks about the Library titles it could play, at most the first similar ones', () => {
		const many = Array.from({ length: 30 }, (_, i) => card(String(100 + i), { in_library: true, title_id: 100 + i }));
		const d: MovieDetails = { similar: [card('1', { in_library: true, title_id: 1 }), ...many] };
		expect(similarOf(d, '1')).toHaveLength(SIMILAR_MAX);
		expect(libraryIds(d, '1')).toEqual(many.slice(0, SIMILAR_MAX).map((c) => c.title_id));
	});
});

describe('loadAfter', () => {
	beforeEach(() => {
		get.mockReset();
	});

	it('looks up the details, then which of them I can play, in one go', async () => {
		get.mockImplementation(async (p: string) => {
			if (p === '/metadata/movie/2') return { year: 2024, collection: coll(card('2'), card('3', { in_library: true, title_id: 30 })) };
			if (p === '/player/titles?ids=30') return { titles: { '30': { server: 1, kind: 'jellyfin', name: 'Den' } } };
			throw new Error(p);
		});
		expect(await loadAfter('2')).toMatchObject({ mode: 'next', item: { titleId: 30, playable: true } });
	});

	it('never fails: nothing to offer instead', async () => {
		get.mockRejectedValue(new Error('off'));
		expect(await loadAfter('2')).toEqual({ tmdb: '2', mode: 'none' });
		expect(await loadAfter('')).toEqual({ tmdb: '', mode: 'none' });
		expect(get).toHaveBeenCalledTimes(1);
	});
});
