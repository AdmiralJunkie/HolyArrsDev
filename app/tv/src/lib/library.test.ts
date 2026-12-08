import { describe, expect, it } from 'vitest';
import { posterUrl, rowsOf, type Title } from './library.ts';

const t = (id: number, kind: 'movie' | 'show', name: string, addedAt = ''): Title => ({
	id,
	kind,
	name,
	poster: null,
	backdrop: null,
	logo: null,
	genres: [],
	addedAt,
	ids: {}
});

describe('library rows', () => {
	it('splits titles into Recently added, Movies and Shows', () => {
		const rows = rowsOf([t(1, 'movie', 'b film', '2026-01-02'), t(2, 'show', 'A show', '2026-01-03'), t(3, 'movie', 'A film 10'), t(4, 'movie', 'A film 9')]);
		expect(rows.map((r) => r.id)).toEqual(['recent', 'movies', 'shows']);
		expect(rows[0].titles.map((x) => x.id)).toEqual([2, 1]);
		expect(rows[1].titles.map((x) => x.name)).toEqual(['A film 9', 'A film 10', 'b film']);
		expect(rows[2].titles.map((x) => x.id)).toEqual([2]);
	});

	it('leaves out empty rows', () => {
		expect(rowsOf([t(1, 'movie', 'Only')]).map((r) => r.id)).toEqual(['movies']);
		expect(rowsOf([])).toEqual([]);
	});
});

describe('posters', () => {
	it('asks the server for its small copy of its own artwork', () => {
		expect(posterUrl('/api/v1/artwork/ab12.jpg')).toBe('/api/v1/artwork/ab12.jpg?size=250');
		expect(posterUrl('/api/v1/artwork/ab12.jpg?v=3')).toBe('/api/v1/artwork/ab12.jpg?v=3&size=250');
		expect(posterUrl('https://image.tmdb.org/t/p/w500/x.jpg')).toBe('https://image.tmdb.org/t/p/w500/x.jpg');
		expect(posterUrl(null)).toBeNull();
	});
});
