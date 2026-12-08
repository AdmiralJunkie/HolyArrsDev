import { describe, expect, it } from 'vitest';
import { clock, dots, epCode, minutesLeft, runtime, TICKS } from './format.ts';

describe('format', () => {
	it('writes clock times', () => {
		expect(clock(0)).toBe('0:00');
		expect(clock(65)).toBe('1:05');
		expect(clock(3725)).toBe('1:02:05');
		expect(clock(-4)).toBe('0:00');
	});

	it('writes runtimes', () => {
		expect(runtime(48)).toBe('48m');
		expect(runtime(112)).toBe('1h 52m');
		expect(runtime(120)).toBe('2h');
		expect(runtime(0)).toBe('');
		expect(runtime(undefined)).toBe('');
	});

	it('counts minutes left', () => {
		expect(minutesLeft(10 * 60 * TICKS, 36 * 60 * TICKS)).toBe('26 min left');
		expect(minutesLeft(36 * 60 * TICKS, 36 * 60 * TICKS)).toBe('1 min left');
	});

	it('names episodes', () => {
		expect(epCode({ season: 1, episode: 3 })).toBe('S1 E3');
		expect(epCode({ season: 1, episode: 1, last: 2 })).toBe('S1 E1-2');
		expect(epCode({ season: 2, episode: 4, last: 4 })).toBe('S2 E4');
	});

	it('joins only the parts that are there', () => {
		expect(dots('Movie', 2001, '', undefined, null, false, '2h')).toBe('Movie · 2001 · 2h');
	});
});
