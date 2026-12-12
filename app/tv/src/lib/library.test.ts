import { describe, expect, it } from 'vitest';
import { homeRows, posterUrl, sectionRows, tilePosters, type Title } from './library.ts';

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
	it('puts the newest titles on Home', () => {
		const rows = homeRows([t(1, 'movie', 'b film', '2026-01-02'), t(2, 'show', 'A show', '2026-01-03'), t(3, 'movie', 'Undated')]);
		expect(rows.map((r) => r.id)).toEqual(['home:recent']);
		expect(rows[0].titles.map((x) => x.id)).toEqual([2, 1]);
		expect(homeRows([])).toEqual([]);
	});

	it('gives a section its kind only: Recently added, big genres, then A to Z', () => {
		const shows = Array.from({ length: 7 }, (_, i) => t(10 + i, 'show', 'Show ' + (7 - i), '2026-02-0' + (i + 1), i < 6 ? ['Drama'] : ['Comedy']));
		const rows = sectionRows([...shows, t(1, 'movie', 'A film', '2026-03-01', ['Drama'])], 'tv');
		expect(rows.map((r) => r.id)).toEqual(['tv:recent', 'tv:g:Drama', 'tv:all']);
		expect(rows[0].titles[0].id).toBe(16);
		expect(rows[1].titles.length).toBe(6);
		expect(rows[2].name).toBe('All shows A–Z');
		expect(rows[2].titles.map((x) => x.name)[0]).toBe('Show 1');
		expect(sectionRows(shows, 'movies')).toEqual([]);
	});

	it('picks the newest posters for a tile', () => {
		const ts = [t(1, 'movie', 'a', '2026-01-01', [], '/p/1.jpg'), t(2, 'movie', 'b', '2026-01-03', [], '/p/2.jpg'), t(3, 'movie', 'c', '2026-01-02'), t(4, 'show', 'd', '2026-01-04', [], '/p/4.jpg')];
		expect(tilePosters(ts, 'movies')).toEqual(['/p/2.jpg', '/p/1.jpg']);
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
