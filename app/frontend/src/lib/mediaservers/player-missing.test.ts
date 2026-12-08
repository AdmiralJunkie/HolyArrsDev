import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
vi.mock('#lib/core/api.ts', () => ({ api: { get: (...a: unknown[]) => get(...a) } }));

const { before, firstAfter, missingNext, today } = await import('./player-missing.ts');

const DAY = '2026-12-08';
// The show: seasons 1 and 2 aired, 3 not yet; season 1 has 4 episodes, season 2 has 3 (its 3rd airs next week).
const seasons = [{ number: 0, aired: 2 }, { number: 1, aired: 4 }, { number: 2, aired: 2 }, { number: 3, aired: 0 }];
const eps: Record<number, { season: number; episode: number; name?: string; air_date?: string }[]> = {
	1: [1, 2, 3, 4].map((n) => ({ season: 1, episode: n, name: `One ${n}`, air_date: `2026-01-0${n}` })),
	2: [{ season: 2, episode: 1, name: 'Two 1', air_date: '2026-11-01' }, { season: 2, episode: 2, name: 'Two 2', air_date: '2026-12-08' }, { season: 2, episode: 3, air_date: '2026-12-15' }]
};

beforeEach(() => {
	get.mockReset();
	get.mockImplementation(async (url: string) => {
		if (url === '/titles/7') return { show: { seasons } };
		const m = /\/titles\/7\/episodes\?season=(\d+)$/.exec(url);
		if (m) return { episodes: eps[Number(m[1])] ?? [] };
		throw new Error(url);
	});
});

describe('the next episode the server lacks', () => {
	it('reads dates and order', () => {
		expect(today(new Date(2026, 0, 5))).toBe('2026-01-05');
		expect(before({ season: 1, episode: 9 }, { season: 2, episode: 1 })).toBe(true);
		expect(before({ season: 2, episode: 1 }, { season: 2, episode: 1 })).toBe(false);
		expect(firstAfter({ season: 1, episode: 1, last: 2 }, eps[1], DAY)).toMatchObject({ episode: 3 });
		expect(firstAfter({ season: 2, episode: 2 }, eps[2], DAY)).toBeNull();
	});

	it('finds the next aired episode after the last one the server has, across seasons', async () => {
		expect(await missingNext(7, { season: 1, episode: 4 }, null, DAY)).toEqual({ season: 2, episode: 1, name: 'Two 1' });
		expect(get.mock.calls.map((c) => c[0])).toEqual(['/titles/7', '/titles/7/episodes?season=1', '/titles/7/episodes?season=2']);
	});

	it('finds a gap: the server goes from E2 to E4, so E3 is missing', async () => {
		expect(await missingNext(7, { season: 1, episode: 2 }, { season: 1, episode: 4 }, DAY)).toEqual({ season: 1, episode: 3, name: 'One 3' });
	});

	it('is nothing when the server has the next one, the show is caught up, or for specials', async () => {
		expect(await missingNext(7, { season: 1, episode: 2 }, { season: 1, episode: 3 }, DAY)).toBeNull();
		expect(await missingNext(7, { season: 2, episode: 2 }, null, DAY)).toBeNull();
		get.mockClear();
		expect(await missingNext(7, { season: 0, episode: 1 }, null, DAY)).toBeNull();
		expect(get).not.toHaveBeenCalled();
	});

	it('stops at the season of the server’s next one, and is nothing when HolyArrs can’t answer', async () => {
		expect(await missingNext(7, { season: 1, episode: 4 }, { season: 1, episode: 9 }, DAY)).toBeNull();
		expect(get.mock.calls.map((c) => c[0])).not.toContain('/titles/7/episodes?season=2');
		get.mockRejectedValue(new Error('down'));
		expect(await missingNext(7, { season: 1, episode: 1 }, null, DAY)).toBeNull();
	});
});
