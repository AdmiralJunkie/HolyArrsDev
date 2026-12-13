import { describe, expect, it } from 'vitest';
import { bigArt, genresOf, gridTitles, homeRows, posterUrl, type Title } from './library.ts';

const t = (id: number, kind: 'movie' | 'show', name: string, addedAt = '', genres: string[] = [], poster: string | null = null): Title => ({
	id,
	kind,
	name,
	poster,
	backdrop: null,
	logo: null,
	genres,
	addedAt,
	ids: {}
});

describe('library rows', () => {
	it('puts the newest titles on Home, then movies and shows', () => {
		const rows = homeRows([t(1, 'movie', 'b film', '2026-01-02'), t(2, 'show', 'A show', '2026-01-03'), t(3, 'movie', 'Undated')]);
		expect(rows.map((r) => r.id)).toEqual(['home:recent', 'home:movies', 'home:shows']);
		expect(rows[0].titles.map((x) => x.id)).toEqual([2, 1]);
		expect(homeRows([])).toEqual([]);
	});

	it('fills a grid with one kind, one genre or all, newest first or A to Z', () => {
		const ts = [t(1, 'show', 'Beta', '2026-01-01', ['Drama']), t(2, 'show', 'alpha', '2026-01-03', ['Comedy', 'Drama']), t(3, 'show', 'Gamma'), t(4, 'movie', 'Film', '2026-01-09', ['Drama'])];
		expect(gridTitles(ts, 'tv', null, 'added').map((x) => x.id)).toEqual([2, 1, 3]);
		expect(gridTitles(ts, 'tv', null, 'name').map((x) => x.id)).toEqual([2, 1, 3]);
		expect(gridTitles(ts, 'tv', 'Comedy', 'added').map((x) => x.id)).toEqual([2]);
		expect(gridTitles(ts, 'movies', 'Drama', 'added').map((x) => x.id)).toEqual([4]);
		expect(genresOf(ts, 'tv')).toEqual(['Drama', 'Comedy']);
	});
});

describe('posters and art', () => {
	it('uses the stored poster, not the 250 px thumbnail', () => {
		expect(posterUrl('/api/v1/artwork/ab12.jpg')).toBe('/api/v1/artwork/ab12.jpg');
		expect(posterUrl('https://image.tmdb.org/t/p/w500/x.jpg')).toBe('https://image.tmdb.org/t/p/w500/x.jpg');
		expect(posterUrl(null)).toBeNull();
	});
	it('asks for backdrops at full size', () => {
		expect(bigArt('/api/v1/artwork/tmdb/w1280/b.jpg')).toBe('/api/v1/artwork/tmdb/original/b.jpg');
		expect(bigArt('https://image.tmdb.org/t/p/w1280/b.jpg')).toBe('https://image.tmdb.org/t/p/original/b.jpg');
		expect(bigArt('/api/v1/artwork/ab12.jpg')).toBe('/api/v1/artwork/ab12.jpg');
		expect(bigArt(null)).toBeNull();
	});
});
