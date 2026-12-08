import { describe, expect, it } from 'vitest';
import { next, remember } from './remote.ts';

// Stand-in elements: a box on screen and the attributes next() reads.
function box(name: string, left: number, top: number, w = 100, h = 100, group?: string): HTMLElement {
	return {
		name,
		isConnected: true,
		getBoundingClientRect: () => ({ left, top, right: left + w, bottom: top + h, width: w, height: h }),
		getAttribute: (a: string) => (a === 'data-nav-group' ? (group ?? null) : null),
		hasAttribute: () => false
	} as unknown as HTMLElement;
}

describe('remote focus moves', () => {
	// A row of three posters, and a row of two below it.
	const a = box('a', 0, 0, 100, 100, 'top');
	const b = box('b', 120, 0, 100, 100, 'top');
	const c = box('c', 240, 0, 100, 100, 'top');
	const d = box('d', 0, 200, 100, 100, 'bottom');
	const e = box('e', 240, 200, 100, 100, 'bottom');
	const all = [a, b, c, d, e];
	const nm = (el: HTMLElement | null) => (el as unknown as { name: string } | null)?.name ?? null;

	it('moves along a row', () => {
		expect(nm(next(a, 'right', all))).toBe('b');
		expect(nm(next(b, 'right', all))).toBe('c');
		expect(nm(next(c, 'left', all))).toBe('b');
		expect(nm(next(c, 'right', all))).toBeNull();
	});

	it('moves to the nearest below or above', () => {
		expect(nm(next(c, 'down', all))).toBe('e');
		expect(nm(next(a, 'down', all))).toBe('d');
		expect(nm(next(e, 'up', all))).toBe('c');
		expect(nm(next(a, 'up', all))).toBeNull();
	});

	it('skips posters drawn off the screen', () => {
		const off = box('off', -300, 200, 100, 100, 'bottom');
		expect(nm(next(a, 'left', [...all, off]))).toBeNull();
	});

	it('goes back to where focus was in a row', () => {
		remember(b);
		expect(nm(next(d, 'up', all))).toBe('b');
	});
});
