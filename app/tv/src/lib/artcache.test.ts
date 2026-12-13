import { describe, expect, it } from 'vitest';
import { artOf, posterOf } from './artcache.ts';

describe('artOf', () => {
	it('gives a TMDB backdrop a quick and a sharp copy through HolyArrs', () => {
		const a = artOf('https://image.tmdb.org/t/p/w1280/bd.jpg');
		expect(a).toEqual({ quick: '/api/v1/artwork/tmdb/w780/bd.jpg', sharp: '/api/v1/artwork/tmdb/original/bd.jpg?size=1920' });
		expect(artOf('/api/v1/artwork/tmdb/original/bd.jpg')).toEqual(a);
	});
	it('uses a stored picture as it is', () => {
		expect(artOf('/api/v1/artwork/ab.jpg')).toEqual({ quick: '/api/v1/artwork/ab.jpg', sharp: '/api/v1/artwork/ab.jpg' });
		expect(artOf(null)).toBeNull();
	});
	it('sends TMDB posters through HolyArrs at 342 px', () => {
		expect(posterOf('https://image.tmdb.org/t/p/w500/p.jpg')).toBe('/api/v1/artwork/tmdb/w342/p.jpg');
		expect(posterOf('/api/v1/artwork/p.jpg')).toBe('/api/v1/artwork/p.jpg');
	});
});
